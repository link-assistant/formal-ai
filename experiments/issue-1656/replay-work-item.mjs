#!/usr/bin/env node
// Replay the hosted planner's last request against the retained read-only evidence.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { planChatStepResolved } from '../../js/agentic/planner.mjs';
import { Progress } from '../../js/agentic/progress.mjs';
import { clientWorkingDirectory } from '../../js/agentic/content.mjs';
import { planWorkItemEvidence } from '../../js/agentic/work_item_evidence.mjs';
import { workItemRecordOf } from '../../js/agentic/work_item_report.mjs';
import { completeOwnedSourceReadFrame } from '../../js/agentic/tool_result.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { extractDraftReplay } from '../../scripts/lib/draft-replay.mjs';

const directory = process.argv[2] ?? 'dev/log/issues/1656/pulls/1661';
const restore = process.argv.includes('--restore-public-repository');
const fullPlanner = process.argv.includes('--full-planner');
const compactRunJson = process.argv.includes('--compact-run-json');
const verbose = process.argv.includes('--verbose');
const stepArgument = process.argv.find(arg => arg.startsWith('--steps='));
const steps = stepArgument === undefined ? 96 : Number(stepArgument.slice('--steps='.length));
assert.ok(Number.isInteger(steps) && steps > 0 && steps <= 96, 'steps must be between 1 and 96');
const run = 46259587596;
const origin = 'https://github.com/link-assistant/formal-ai';
const dialog = join(directory, 'runs', `artifacts-${run}`, 'hive-mind-draft-session-1656-1',
  'formal-ai-dialog', 'dialog_9b023e73feb86394.lino');
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const metadata = json(join(directory, 'runs', `${run}.json`));
const issue = json(join(directory, 'github', 'issue.json'));
const capture = extractDraftReplay(read(dialog), {
  issue: issue.number, run, sourceCommit: metadata.headSha, family: 'related-evidence'
});
assert.equal(capture.captured.reason, 'RelatedEvidenceUnread');
const messages = structuredClone(capture.messages);
if (restore) {
  // Restore only public issue links independently confirmed by the issue snapshot.
  const publicUrls = new Set([issue.html_url, ...issue.body.match(/https:\/\/[^\s<>"'`\)\]]+/gu)]);
  const prefix = 'https://github.com/link-assistant/[REDACTED]';
  function restorePublicUrl(content) {
    return content.replace(/https:\/\/github\.com\/link-assistant\/\[REDACTED\][^\s<>"'`\)\]]*/gu, url => {
      const restored = origin + url.slice(prefix.length);
      return publicUrls.has(restored) ? restored : url;
    });
  }
  for (const message of messages) {
    if (typeof message.content === 'string') message.content = restorePublicUrl(message.content);
    for (const call of message.tool_calls ?? []) call.function.arguments = restorePublicUrl(call.function.arguments);
  }
}

const evidence = new Map();
const runRecords = join(directory, 'runs', 'actions-run-records');
if (lstatSync(runRecords, { throwIfNoEntry: false })?.isDirectory()) {
  for (const name of readdirSync(runRecords).filter(name => /^\d+\.json$/u.test(name))) {
    const record = json(join(runRecords, name));
    if (record.html_url === `${origin}/actions/runs/${record.id}`
      && record.url === `https://api.github.com/repos/link-assistant/formal-ai/actions/runs/${record.id}`) {
      evidence.set(record.url, JSON.stringify(record));
    }
  }
}
for (const name of ['repository.json', 'commit-142013a.json']) {
  const path = join(directory, 'github', name);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) continue;
  const snapshot = json(path);
  if (snapshot.html_url === origin || snapshot.html_url?.startsWith(origin + '/commit/')) {
    evidence.set(snapshot.html_url, JSON.stringify(snapshot, null, 2));
  }
}
for (const name of readdirSync(join(directory, 'runs')).filter(name => /^\d+\.json$/u.test(name))) {
  const runData = json(join(directory, 'runs', name));
  const url = runData.url ?? runData.html_url;
  if (url?.startsWith(origin + '/actions/runs/')) {
    evidence.set(url, JSON.stringify(runData, null, compactRunJson ? 0 : 2));
  }
}
for (const line of read(join(directory, 'templates', 'current-refs.tsv')).trim().split('\n')) {
  const [repository, branch, commit] = line.split('\t');
  const language = /^link-foundation\/([a-z]+)-ai-driven-development-pipeline-template$/u.exec(repository)?.[1];
  if (!language) continue;
  const tree = json(join(directory, 'templates', language, 'tree.json'));
  assert.equal(tree.sha, commit);
  evidence.set(`https://github.com/${repository}`, JSON.stringify({
    repository, branch, commit, truncated: tree.truncated,
    paths: tree.tree.filter(row => row.path.startsWith('.github/') || row.path.startsWith('scripts/'))
  }, null, 2));
}
evidence.set('https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md',
  read(join(directory, 'templates', 'hive-mind-CI-CD-BEST-PRACTICES.md')));

// Read and glob responses come only from tracked Git paths. No captured command runs.
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  .split('\0').filter(Boolean);
const trackedPaths = new Set(tracked);
const workspace = clientWorkingDirectory(messages);
const transcript = [];
await installNodeHost(new WorkerHost({
  WebAssembly: {
    compile() { throw Error('LocalProductWasmForbidden'); },
    instantiate() { throw Error('LocalProductWasmForbidden'); }
  }
}));
const capturedRead = Progress.scan(messages).fetched_pages;
assert.equal(capturedRead.length, 1, 'expected the captured issue read');
const [[workItem, source]] = capturedRead;
assert.ok(source.startsWith(issue.title + '\n\n'));

for (let index = 0; index < steps; index++) {
  const result = fullPlanner ? await planChatStepResolved(messages, capture.tools)
    : planWorkItemEvidence(source.trim(), messages, capture.tools, workItem);
  if (result?.kind !== 'tool_calls') {
    const record = workItemRecordOf(result);
    assert.ok(record, 'expected a work-item evidence record');
    assert.deepEqual(record.effects, []);
    assert.equal(record.authored, false);
    assert.equal(record.verified, false);
    console.log(JSON.stringify({ capture: capture.captured, candidate: execFileSync('git', ['rev-parse', 'HEAD'],
      { encoding: 'utf8' }).trim(), restoredPublicRepository: restore, fullPlanner,
      compactRunJson, plannerTurns: index + 1, transcript, record }, null, 2));
    process.exit(0);
  }
  assert.ok(result.calls.length > 0);
  const requested = [];
  const replies = [];
  for (const [callIndex, call] of result.calls.entries()) {
    const args = JSON.parse(call.arguments);
    const target = args.url ?? args.filePath ?? args.file_path ?? args.path ?? args.pattern;
    let response;
    if (call.tool === 'webfetch') {
      response = evidence.get(args.url) ?? 'Error: evidence was not retained for this URL';
    } else if (call.tool === 'read') {
      const path = workspace && target.startsWith(`${workspace}/`) ? target.slice(workspace.length + 1) : target;
      response = trackedPaths.has(path) && lstatSync(path, { throwIfNoEntry: false })?.isFile()
        ? completeOwnedSourceReadFrame(read(path)) : 'Error: tracked source unavailable';
    } else if (call.tool === 'glob') {
      const name = /^\*\*\/([^*/?[\]{}]+)$/u.exec(args.pattern ?? '')?.[1];
      response = name === undefined ? '' : tracked.filter(path => path.split('/').at(-1) === name).join('\n');
    } else {
      assert.fail(`unexpected replay action ${call.tool}`);
    }
    const observation = { tool: call.tool, target, retained: !response.startsWith('Error:') };
    transcript.push(observation);
    if (verbose) console.error(JSON.stringify(observation));
    const id = `replay-${index}-${callIndex}`;
    requested.push({ id, type: 'function', function: { name: call.tool, arguments: call.arguments } });
    replies.push({ role: 'tool', tool_call_id: id, name: call.tool, content: response });
  }
  messages.push({ role: 'assistant', content: '', tool_calls: requested }, ...replies);
}
if (stepArgument !== undefined) {
  console.log(JSON.stringify({ capture: capture.captured, restoredPublicRepository: restore,
    fullPlanner, compactRunJson, transcript }, null, 2));
  process.exit(0);
}
assert.fail('the replay exceeded its 96-step bound');
