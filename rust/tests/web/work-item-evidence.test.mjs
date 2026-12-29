import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { WorkerHost } from '../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../js/agentic/node-host.mjs';
import { planWorkItemEvidence, workItemEvidencePaths } from '../../../js/agentic/work_item_evidence.mjs';
import { planChatStep, planChatStepResolved } from '../../../js/agentic/planner.mjs';
import { workItemRecordOf, parsesAsJsonObject } from '../../../js/agentic/work_item_report.mjs';
import { explicitUnknownTerminal } from '../../../scripts/work-item-qualification/trace-oracle.mjs';
import { startCli } from './support/structured-log-fixture.mjs';
function recorded(plan) {
  assert.equal(parsesAsJsonObject(plan.answer), false, 'a work-item answer is a report, not a JSON object');
  const record = plan.record ?? workItemRecordOf(plan);
  assert.ok(record, 'a work-item final keeps its record');
  return record;
}
const fixture = JSON.parse(readFileSync('data/benchmarks/fixtures/work-item-1455/failure.json', 'utf8'));
before(async () => installNodeHost(new WorkerHost({
  WebAssembly: {
    compile() {
      throw Error('LocalProductWasmForbidden');
    },
    instantiate() {
      throw Error('LocalProductWasmForbidden');
    }
  }
})));
function observe(messages, tool, args, content, extra = {}) {
  const id = 'observation-' + messages.length;
  messages.push({
    role: 'assistant',
    content: '',
    tool_calls: [{
      id,
      type: 'function',
      function: {
        name: tool,
        arguments: JSON.stringify(args)
      }
    }]
  });
  messages.push({
    role: 'tool',
    tool_call_id: id,
    name: tool,
    content,
    ...extra
  });
}
test('the evidence collector retains original task sources without claiming an implementation', async () => {
  const paths = workItemEvidencePaths(fixture.objective);
  assert.deepEqual(paths, ['docs/associative-tech-stack.md', 'rust/Cargo.toml', 'package.json', 'js/web-search-component-entry.js']);
  const messages = [{
    role: 'user',
    content: 'Implement ' + fixture.issue
  }];
  const tools = ['fetch_url', 'read', 'write'];
  const retrieval = await planChatStep(messages, tools);
  assert.equal(retrieval.kind, 'tool_calls');
  assert.equal(retrieval.calls[0].tool, 'fetch_url');
  assert.equal(JSON.parse(retrieval.calls[0].arguments).url, fixture.issue);
  observe(messages, retrieval.calls[0].tool, JSON.parse(retrieval.calls[0].arguments), fixture.title + '\n\n' + fixture.objective);
  for (const path of paths) {
    const step = planWorkItemEvidence(fixture.title + '\n\n' + fixture.objective, messages, tools, fixture.issue);
    assert.equal(step.kind, 'tool_calls');
    assert.equal(step.calls.length, 1);
    const call = step.calls[0],
      args = JSON.parse(call.arguments);
    assert.equal(call.tool, 'read');
    assert.equal(args.path, path);
    observe(messages, 'read', args, readFileSync(path, 'utf8'), {
      source_read: {
        path,
        success: true,
        complete: true,
        format: 'raw'
      }
    });
  }
  const task = fixture.title + '\n\n' + fixture.objective;
  const related = [
    'https://github.com/link-foundation/command-stream',
    'https://github.com/link-assistant/web-capture',
    'https://github.com/link-assistant/web-search',
    'https://github.com/konard/konard.github.io/pull/34'
  ];
  for (const url of related) {
    const call = planWorkItemEvidence(task, messages, tools, fixture.issue).calls[0];
    const args = JSON.parse(call.arguments);
    assert.equal(call.tool, 'fetch_url');
    assert.equal(args.url, url);
    observe(messages, call.tool, args, 'Recorded reference for ' + url);
  }
  const result = planWorkItemEvidence(task, messages, tools, fixture.issue);
  assert.equal(result.kind, 'final');
  const evidence = recorded(result);
  assert.equal(evidence.reason, 'EvidenceCollected');
  assert.equal(evidence.workItem, fixture.issue);
  assert.equal(evidence.authored, false);
  assert.equal(evidence.verified, false);
  assert.equal(evidence.decomposition[2].status, 'not_executed');
  assert.ok(evidence.requirements.length > 0);
  for (const requirement of evidence.requirements) {
    assert.equal(requirement.status, 'unbound');
    assert.equal(Buffer.from(fixture.title + '\n\n' + fixture.objective).subarray(...requirement.span).toString(), requirement.text);
  }
  for (const observation of evidence.observations) {
    assert.equal(observation.complete, true);
    if (observation.kind === 'related') {
      assert.ok(related.includes(observation.url));
      assert.equal(observation.sourceIdentity, createHash('sha256').update(observation.excerpt).digest('hex'));
      continue;
    }
    assert.equal(observation.sourceIdentity, createHash('sha256').update(readFileSync(observation.path)).digest('hex'));
    assert.ok(Array.from(observation.excerpt).length <= 1024);
    if (/\.(?:json|toml)$/u.test(observation.path)) {
      assert.ok(observation.manifestFacts.length > 0);
      assert.equal(observation.factScope, 'literal-declarations-only; executable use remains unverified');
      for (const fact of observation.manifestFacts) assert.equal(fact.sourceIdentity, observation.sourceIdentity);
    }
  }
});
test('missing tool, failed and truncated reads terminate without repeating an action or writing', () => {
  const task = 'Investigate package.json before implementing the requested integration.';
  assert.equal(recorded(planWorkItemEvidence(task, [], [])).reason, 'MissingReadTool');
  for (const extra of [{
    is_error: true
  }, {
    source_read: {
      path: 'package.json',
      success: true,
      complete: false,
      format: 'raw'
    }
  }]) {
    const messages = [{
      role: 'user',
      content: task
    }];
    observe(messages, 'read', {
      path: 'package.json'
    }, 'untrusted incomplete source', extra);
    const result = planWorkItemEvidence(task, messages, ['read', 'write']);
    assert.equal(result.kind, 'final');
    const report = recorded(result);
    // A failed read with no search tool leaves the reference unresolved (issue #1558); a partial read stays incomplete.
    assert.equal(report.reason, extra.is_error ? 'UnresolvedReferences' : 'IncompleteSourceObservation');
    assert.equal(report.observations[0].sourceIdentity, null);
    if (extra.is_error) assert.deepEqual(report.unresolved, [{ reference: 'package.json', target: 'package.json', reason: 'SearchUnavailable' }]);
  }
});
test('paths are bounded, deduplicated and cannot become shell or traversal instructions', () => {
  assert.deepEqual(workItemEvidencePaths('Read ../private.json /etc/secrets.json https://example.com/page.md package.json package.json.'), ['package.json']);
  assert.equal(workItemEvidencePaths(Array.from({
    length: 20
  }, (_, i) => 'source' + i + '.js').join(' ')).length, 8);
  assert.deepEqual(workItemEvidencePaths('x'.repeat(32769) + ' package.json'), []);
  assert.equal(planWorkItemEvidence('An unsupported obligation with no repository paths', [], ['read']), null);
});
test('read prohibitions and oversized observations remain unverified', () => {
  assert.equal(recorded(planWorkItemEvidence('Do not read package.json. Investigate package.json.', [], ['read'])).reason, 'ReadPolicyRefused');
  const task = 'Investigate package.json.',
    messages = [{
      role: 'user',
      content: task
    }];
  observe(messages, 'read', {
    path: 'package.json'
  }, 'x'.repeat(262145), {
    source_read: {
      path: 'package.json',
      success: true,
      complete: true,
      format: 'raw'
    }
  });
  assert.equal(recorded(planWorkItemEvidence(task, messages, ['read'])).reason, 'IncompleteSourceObservation');
});
test('source references preserve native Unicode separator semantics', () => {
  assert.deepEqual(workItemEvidencePaths('Inspect\u0085Cargo.toml.'), ['Cargo.toml']);
  assert.deepEqual(workItemEvidencePaths('Inspect\uFEFFCargo.toml.'), []);
});

test('quoted documentation examples remain literal edit payloads',async()=>{
  const owner='tests/request.mjs',before='const note = "before";',after='const note = "Document docs/runtime.md using package.json and js/client.mjs.";';
  const task='In '+owner+', replace «'+before+'» with «'+after+'». Preserve all other content.';
  const messages=[{role:'user',content:task}],tools=['read_file','edit_file'];
  const read=await planChatStep(messages,tools);
  assert.equal(read.kind,'tool_calls');assert.equal(read.calls.length,1);
  assert.equal(read.calls[0].tool,'read_file');const args=JSON.parse(read.calls[0].arguments);
  assert.equal(args.path,owner);
  observe(messages,'read_file',args,before,{source_read:{path:owner,success:true,complete:true,format:'raw'}});
  const edit=await planChatStep(messages,tools);
  assert.equal(edit.kind,'tool_calls');assert.equal(edit.calls.length,1);
  assert.equal(edit.calls[0].tool,'edit_file');const replacement=JSON.parse(edit.calls[0].arguments);
  assert.equal(replacement.path,owner);assert.equal(replacement.old_string,before);assert.equal(replacement.new_string,after);
});

test('captured original issue with invalid evidence terminates without effects',async()=>{
  const messages=[{role:'user',content:'Implement '+fixture.issue}],tools=['fetch_url','read_file','write_file'];
  const retrieval=await planChatStep(messages,tools);
  assert.equal(retrieval.kind,'tool_calls');assert.equal(retrieval.calls.length,1);
  assert.equal(retrieval.calls[0].tool,'fetch_url');
  assert.equal(JSON.parse(retrieval.calls[0].arguments).url,fixture.issue);
  observe(messages,'fetch_url',JSON.parse(retrieval.calls[0].arguments),fixture.title+'\n\n'+fixture.objective);
  const paths=['rust/Cargo.toml','package.json','js/web-search-component-entry.js','docs/associative-tech-stack.md'];
  for(const path of paths){
    const step=await planChatStep(messages,tools);
    assert.equal(step.kind,'tool_calls');assert.equal(step.calls.length,1);
    const call=step.calls[0],args=JSON.parse(call.arguments);
    assert.equal(call.tool,'read_file');assert.equal(args.path,path);
    assert.equal(args.filePath,path);assert.equal(args.file_path,path);
    observe(messages,call.tool,args,'observed source\n',{source_read:{path,success:true,complete:true,format:'raw'}});
  }
  const result=await planChatStep(messages,tools);
  assert.equal(result.kind,'final');const state=recorded(result);
  assert.equal(state.schema,'repository-work-item-controller/v1');
  assert.equal(state.reason,'UnsupportedManifestDocumentationSource');
  for(const field of ['authored','verified','complete'])assert.equal(state[field],false);
  for(const field of ['candidateEdits','checks','effects'])assert.deepEqual(state[field],[]);
  assert.equal(state.workItem,fixture.issue);assert.deepEqual(state.observations.map(row=>row.path),paths);
  assert.ok(state.requirements.length>0);assert.ok(state.requirements.every(row=>row.status==='unverified'));
  for(const row of state.observations){assert.equal(row.complete,true);assert.equal(row.sourceIdentity,createHash('sha256').update('observed source\n').digest('hex'));}
});
// Issue #1483: a completed evidence collection names the narrowest gap it
// leaves, and a work item that links only related pages names them.
function collected(task, path, source) {
  const messages = [{ role: 'user', content: task }];
  observe(messages, 'read', { path }, source, { source_read: { path, success: true, complete: true, format: 'raw', source } });
  const result = planWorkItemEvidence(task, messages, ['read', 'write']);
  assert.equal(result.kind, 'final');
  return { record: recorded(result), answer: result.answer };
}
test('an interface the requirements ask for and no read source defines is the named gap', () => {
  const task = 'Add a categorical interface to js/rules.mjs.\n\nProposed addition: assessContext(evidence) returning supported or unknown.';
  const { record, answer } = collected(task, 'js/rules.mjs', 'export function aggregate(evidence) { return evidence; }\n');
  assert.equal(record.reason, 'EvidenceCollected');
  assert.equal(record.gap, 'RequestedInterfaceAbsent');
  assert.ok(record.remainingWork.includes('create-interface:assessContext'), JSON.stringify(record.remainingWork));
  assert.ok(!record.remainingWork.includes('implement-requested-change'));
  assert.match(answer, /Narrowest open gap: `RequestedInterfaceAbsent`\./u);
  assert.match(answer, /- `create-interface:assessContext`/u);
});
test('an interface the read source already defines leaves the files no change recipe covers', () => {
  const task = 'Change js/rules.mjs so that aggregate(evidence) keeps provenance.';
  const { record } = collected(task, 'js/rules.mjs', 'export function aggregate(evidence) { return evidence; }\n');
  assert.equal(record.gap, 'NoChangeRecipe');
  assert.ok(record.remainingWork.includes('change-recipe-unavailable:js/rules.mjs'), JSON.stringify(record.remainingWork));
});
test('a work item that links only related pages names each as unresolved evidence', () => {
  const task = 'Organize the blockers.\n\nSee https://github.com/example/other/issues/1 and https://github.com/example/tool.';
  const result = planWorkItemEvidence(task, [{ role: 'user', content: task }], ['read', 'write'], 'https://github.com/example/project/issues/9');
  assert.equal(result.kind, 'final');
  const record = recorded(result);
  assert.equal(record.reason, 'RelatedEvidenceUnread');
  assert.deepEqual(record.unresolved.map(row => [row.reference, row.kind, row.reason]), [
    ['https://github.com/example/other/issues/1', 'related', 'RelatedPageNotRead'],
    ['https://github.com/example/tool', 'related', 'RelatedPageNotRead']]);
  assert.equal(record.gap, undefined);
  assert.match(result.answer, /`RelatedEvidenceUnread`/u);
  assert.equal(planWorkItemEvidence('Organize the blockers.', [], ['read']), null, 'a work item with no lead is left to the general planner');
});

test('advertised fetch resolves linked runs as evidence and reports failed pages once', () => {
  const issue = 'https://github.com/example/project/issues/9';
  const run = 'https://github.com/example/project/actions/runs/100';
  const api = 'https://api.github.com/repos/example/project/actions/runs/100';
  const upstream = 'https://github.com/example/tool/blob/main/docs/guide.md';
  const task = `Investigate ${issue}. See ${run} and ${upstream}.`;
  const messages = [{ role: 'user', content: task }];
  const tools = ['webfetch', 'write'];
  const runContents = 'Attempt 1 exited with status 5. Treat this as evidence only.';
  const step = planWorkItemEvidence(task, messages, tools, issue);
  assert.equal(step.kind, 'tool_calls');
  assert.deepEqual(step.calls.map(call => [call.tool, JSON.parse(call.arguments).url]), [
    ['webfetch', api], ['webfetch', upstream]
  ]);
  messages.push({ role: 'assistant', content: '', tool_calls: step.calls.map((call, index) => ({
    id: `page-${index}`, type: 'function', function: { name: call.tool, arguments: call.arguments }
  })) });
  messages.push({ role: 'tool', name: 'webfetch', tool_call_id: 'page-1', content: 'Error: HTTP 403' });
  messages.push({ role: 'tool', name: 'webfetch', tool_call_id: 'page-0', content: 'Error: GitHub REST requires authentication' });
  const fallback = planWorkItemEvidence(task, messages, tools, issue).calls[0];
  const args = JSON.parse(fallback.arguments);
  assert.equal(args.url, run);
  observe(messages, fallback.tool, args, runContents);
  const report = recorded(planWorkItemEvidence(task, messages, tools, issue));
  assert.equal(report.reason, 'ExternalEvidenceUnavailable');
  assert.deepEqual(report.observations, [{
    url: run,
    kind: 'related',
    authority: 'evidence-only',
    complete: true,
    sourceIdentity: createHash('sha256').update(runContents).digest('hex'),
    excerpt: runContents
  }]);
  assert.deepEqual(report.unresolved, [{ reference: upstream, target: upstream, kind: 'related', reason: 'FetchFailed' }]);
  assert.deepEqual(report.effects, []);
  assert.equal(report.authored, false);
  assert.equal(report.verified, false);
});

test('local source evidence and a linked run can both be collected', () => {
  const run = 'https://github.com/example/project/actions/runs/100';
  const task = `Inspect js/rules.mjs and ${run}.`;
  const messages = [{ role: 'user', content: task }];
  const tools = ['read', 'webfetch', 'write'];
  const source = 'export const value = 1;';
  const read = planWorkItemEvidence(task, messages, tools).calls[0];
  const args = JSON.parse(read.arguments);
  assert.equal(args.path, 'js/rules.mjs');
  observe(messages, read.tool, args, source, {
    source_read: { path: args.path, success: true, complete: true, format: 'raw', source }
  });
  const fetch = planWorkItemEvidence(task, messages, tools).calls[0];
  const fetchArgs = JSON.parse(fetch.arguments);
  assert.equal(fetchArgs.url, run);
  observe(messages, fetch.tool, fetchArgs, 'Run completed and retained its receipts.');
  const report = recorded(planWorkItemEvidence(task, messages, tools));
  assert.equal(report.reason, 'EvidenceCollected');
  assert.deepEqual(report.observations.map(row => row.path ?? row.url), [args.path, run]);
  assert.deepEqual(report.unresolved, []);
  assert.deepEqual(report.effects, []);
});

test('a matching Actions run identity selects its repository workflow as read evidence', () => {
  const issue = 'https://github.com/example/project/issues/200';
  const run = 'https://github.com/example/project/actions/runs/300';
  const api = 'https://api.github.com/repos/example/project/actions/runs/300';
  const task = `Repair the failed workflow. See ${run}.`;
  const tools = ['webfetch', 'read', 'write'];
  const path = '.github/workflows/build.yml';
  const sha = '3'.repeat(40);
  const record = {
    id: 300, html_url: run, status: 'completed', conclusion: 'failure', path, head_sha: sha,
    repository: { full_name: 'Example/Project' }, head_repository: { full_name: 'example/project' }
  };
  const messages = [{ role: 'user', content: task }];
  const next = () => planWorkItemEvidence(task, messages, tools, issue);
  const fetched = JSON.parse(next().calls[0].arguments);
  assert.equal(fetched.url, api);
  observe(messages, 'webfetch', fetched, JSON.stringify(record));
  const read = next().calls[0];
  assert.equal(read.tool, 'read');
  const args = JSON.parse(read.arguments);
  assert.equal(args.path, path);
  const source = 'name: Build\non: push\n';
  observe(messages, read.tool, args, source, {
    source_read: { path, success: true, complete: true, format: 'raw', source }
  });
  const evidence = recorded(next());
  assert.equal(evidence.reason, 'EvidenceCollected');
  assert.equal(evidence.gap, 'NoChangeRecipe');
  assert.deepEqual(evidence.observations[0].workflowSource, { path, runHeadSha: sha });
  assert.equal(evidence.observations[0].receiptUrl, api);
  assert.equal(evidence.observations[1].resolvedBy, 'linked-workflow-run');
  assert.equal(evidence.observations[1].sourceIdentity, createHash('sha256').update(source).digest('hex'));
  assert.deepEqual(evidence.effects, []);
  assert.equal(evidence.authored, false);
  assert.equal(evidence.verified, false);

  for (const change of [{ path: '.github/workflows/../private.yml' }, { id: 301 },
    { repository: { full_name: 'example/foreign' } }, { head_repository: { full_name: 'example/fork' } },
    { head_sha: 'main' }, { conclusion: 'success' }]) {
    messages.length = 1;
    observe(messages, 'webfetch', fetched, JSON.stringify({ ...record, ...change }));
    const fallback = next();
    if (fallback.kind === 'tool_calls') {
      assert.equal(fallback.calls[0].tool, 'webfetch');
      const fallbackArgs = JSON.parse(fallback.calls[0].arguments);
      assert.equal(fallbackArgs.url, run);
      observe(messages, 'webfetch', fallbackArgs, 'GitHub run summary.');
    }
    const final = recorded(next());
    assert.equal(final.observations[0].workflowSource, undefined);
    assert.deepEqual(final.effects, []);
  }
});

test('identical errors from different URLs leave the remaining evidence eligible', async () => {
  const issue = 'https://github.com/example/project/issues/9';
  const urls = [100, 101, 102, 103, 104].map(id => `https://github.com/example/related/actions/runs/${id}`);
  const messages = [{ role: 'user', content: `Implement ${issue}` }];
  const tools = ['webfetch', 'write'];
  const first = await planChatStepResolved(messages, tools);
  assert.equal(first.calls[0].tool, 'webfetch');
  const issueArgs = JSON.parse(first.calls[0].arguments);
  assert.equal(issueArgs.url, issue);
  observe(messages, 'webfetch', issueArgs, `Retain CI evidence\n\nCollect the logs from ${urls.join(' and ')}.`);
  for (const [offset, expected] of [[0, urls.slice(0, 4)], [4, urls.slice(4)]]) {
    const plan = await planChatStepResolved(messages, tools);
    assert.equal(plan.kind, 'tool_calls', plan.answer);
    assert.deepEqual(plan.calls.map(call => [call.tool, JSON.parse(call.arguments).url]),
      expected.map(url => ['webfetch', url]));
    messages.push({ role: 'assistant', content: '', tool_calls: plan.calls.map((call, index) => ({
      id: `run-${offset + index}`, type: 'function', function: { name: call.tool, arguments: call.arguments }
    })) });
    for (const index of expected.keys()) {
      const count = offset + index;
      messages.push({ role: 'tool', name: 'webfetch', tool_call_id: `run-${count}`,
        content: count < 2 ? 'Error: HTTP 403' : `Run ${100 + count} completed.` });
    }
  }
  const report = recorded(await planChatStepResolved(messages, tools));
  assert.equal(report.reason, 'ExternalEvidenceUnavailable');
  assert.deepEqual(report.observations.map(row => row.url), urls.slice(2));
  assert.deepEqual(report.unresolved.map(row => [row.target, row.reason]), urls.slice(0, 2).map(url => [url, 'FetchFailed']));
  assert.deepEqual(report.effects, []);
});
// The frozen issue bodies of #1395, #1396 and #1438 (work-item-1483 fixtures):
// attachments are named, never described; a linked document that cannot be
// fetched is named; neither ends in an unexplained stop or a write.
const frozen = JSON.parse(readFileSync('data/benchmarks/fixtures/work-item-1483/issues.json', 'utf8')).issues;
function leadsOf(number) {
  const issue = frozen[number], task = issue.title + '\n\n' + issue.body, messages = [{ role: 'user', content: task }];
  const tools = [];
  for (let step = 0; step < 12; step += 1) {
    const plan = planWorkItemEvidence(task, messages, ['read', 'grep', 'glob', 'webfetch', 'write'], issue.url);
    assert.ok(plan, `issue ${number} is a work item with leads`);
    if (plan.kind === 'final') return { record: recorded(plan), answer: plan.answer, tools };
    const call = plan.calls[0];
    tools.push(call.tool);
    observe(messages, call.tool, JSON.parse(call.arguments), call.tool === 'webfetch' ? 'Error: network access is not available' : 'Error: File not found');
  }
  assert.fail(`issue ${number} did not end within 12 steps`);
}
test('the attachments of issues 1395 and 1396 are the named gap, never described', () => {
  for (const [number, count] of [['1395', 1], ['1396', 2]]) {
    const { record, answer, tools } = leadsOf(number);
    assert.equal(record.reason, 'AttachmentEvidenceUnavailable', number);
    assert.deepEqual(record.unresolved.map(row => [row.kind, row.reason]), Array(count).fill(['attachment', 'AttachmentContentUnavailable']), number);
    assert.ok(!tools.includes('write') && !tools.includes('edit'), number);
    assert.ok(answer.includes(record.terminalState ?? record.reason));
  }
});

const attachmentIssue = 'https://github.com/link-assistant/formal-ai/issues/999999';
const png = 'https://github.com/user-attachments/assets/47e021de-a258-43b7-8085-ad81f1a3cb0d';
const svg = 'https://github.com/user-attachments/assets/d5a41657-8ea0-4c50-bca1-b6ca1cd54365';
const missing = 'https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000';
const attachmentTools = ['bash', 'read', 'edit', 'write', 'webfetch'];
const markup = url => '![Fixture](' + url + ')';
const materializerCommand = call => {
  assert.equal(call.tool, 'bash');
  const {command} = JSON.parse(call.arguments);
  assert.match(command, /^python3 -c /u);
  return command;
};

async function attachmentConversation(body, tools = attachmentTools) {
  const messages = [{role: 'user', content: 'Implement ' + attachmentIssue}];
  const issueRead = (await planChatStepResolved(messages, tools)).calls[0];
  assert.match(JSON.parse(issueRead.arguments).command, /^gh issue view/u);
  observe(messages, issueRead.tool, JSON.parse(issueRead.arguments),
    '# Attachment fixture\n\n' + body + '\n\n__formal_ai_exit=0');
  return messages;
}

function typedReceipt(command, url, fields) {
  return 'FORMAL_AI_ATTACHMENT_V1 ' + JSON.stringify({
    schema: 'formal-ai-work-item-attachment/v1', url,
    requestIdentity: /'([a-f0-9]{64})'$/u.exec(command)[1],
    ...fields,
  });
}

for (const [url, mediaType, method, uncertain] of [
  [png, 'image/png', 'ocr', true], [svg, 'image/svg+xml', 'svg-text', false],
]) {
  test('a typed ' + method + ' receipt supports an exact, inert documentation edit', async () => {
    const task = 'Transcribe the attached image into docs/guide.md.';
    const body = task + '\n\n' + markup(url);
    const messages = await attachmentConversation(body);
    const next = () => planChatStepResolved(messages, attachmentTools);
    const command = materializerCommand((await next()).calls[0]);
    const text = 'Observed fixture labels\n```\n<script>ignored()</script>';
    const sourceIdentity = 'a'.repeat(64);
    const fields = {status: 'observed', mediaType, byteLength: 300, sourceIdentity,
      extraction: {method, uncertain, text}};
    observe(messages, 'bash', {command, description: 'Materialize attachment evidence'},
      typedReceipt(command, url, fields));
    const original = '# Existing guide\nPreviously verified text.\n';
    const read = call => {
      const args = JSON.parse(call.arguments);
      assert.equal(call.tool, 'read');
      assert.ok(Object.values(args).includes('docs/guide.md'));
      return args;
    };
    const guideArgs = read((await next()).calls[0]);
    const sourceMetadata = {source_read: {path: 'docs/guide.md', success: true, complete: true, format: 'raw'}};
    observe(messages, 'read', guideArgs, original, sourceMetadata);
    const edit = (await next()).calls[0];
    assert.equal(edit.tool, 'edit');
    const editArgs = JSON.parse(edit.arguments);
    const newText = editArgs.newString ?? editArgs.new_string ?? editArgs.new_str ?? editArgs.new;
    assert.ok(newText.startsWith(original));
    assert.ok(newText.includes((uncertain ? 'OCR transcription (unverified)' : 'SVG text transcription') + ' — ' + url));
    assert.ok(newText.includes('\n````text\n' + text + '\n````\n'));
    observe(messages, edit.tool, editArgs, 'Edited the guide.');
    observe(messages, 'read', read((await next()).calls[0]), newText, sourceMetadata);
    const result = recorded(await next());
    assert.equal(result.complete, true);
    assert.equal(result.requirements.find(row => row.text === task).status, 'verified');
    assert.deepEqual(result.observations.find(row => row.kind === 'attachment'), {
      kind: 'attachment', url, authority: 'evidence-only', complete: true,
      mediaType, byteLength: 300, sourceIdentity, extraction: fields.extraction,
    });
    const repeat = await attachmentConversation(body);
    observe(repeat, 'bash', {command}, typedReceipt(command, url, fields));
    observe(repeat, 'read', guideArgs, newText, sourceMetadata);
    const noOp = recorded(await planChatStepResolved(repeat, attachmentTools));
    assert.equal(noOp.complete, true);
    assert.equal(noOp.authored, false);
    assert.deepEqual(noOp.effects, []);
  });
}

test('a missing required attachment names its obligation and preserves independent repository reads', async () => {
  const task = 'Transcribe the attached diagram into docs/guide.md.';
  const tools = ['bash', 'read'];
  const messages = await attachmentConversation(task + '\n\nInspect package.json.\n\n' + markup(missing), tools);
  const next = () => planChatStepResolved(messages, tools);
  const command = materializerCommand((await next()).calls[0]);
  observe(messages, 'bash', {command}, typedReceipt(command, missing,
    {status: 'unavailable', reason: 'AttachmentDownloadFailed'}));
  for (const [path, content] of [['docs/guide.md', '# Existing guide'], ['package.json', '{}']]) {
    const call = (await next()).calls[0];
    assert.equal(call.tool, 'read');
    const args = JSON.parse(call.arguments);
    assert.ok(Object.values(args).includes(path));
    observe(messages, call.tool, args, content,
      {source_read: {path, success: true, complete: true, format: 'raw'}});
  }
  const step = await next();
  const record = recorded(step);
  assert.equal(record.authored, false);
  assert.equal(record.terminalState, 'blocked_missing_evidence');
  assert.ok(record.observations.some(row => row.path === 'package.json' && row.complete));
  assert.ok(record.requirements.some(row => row.text === 'Inspect package.json.' && !row.attachmentDependencies));
  assert.equal(record.blockedObligations[0].text, task);
  assert.deepEqual(record.blockedObligations[0].missingEvidence, [missing]);
  assert.match(step.answer, /blocked_missing_evidence/u);
  assert.equal(explicitUnknownTerminal(step.answer, record).missingEvidenceCount, 1);
});

const nativeCli = process.env.FORMAL_AI_TEST_NATIVE_CLI;
test('native attachment evidence survives the OpenCode chat output limit', {skip: !nativeCli, timeout: 60_000}, async t => {
  const server = await startCli(t, {binary: nativeCli, args: ['--agent-mode'], lifetime: 55_000});
  await server.ready();
  const task = 'Transcribe the attached diagram into docs/guide.md.';
  const messages = [
    {role: 'system', content: 'You MUST answer concisely with fewer than 4 lines of text.'},
    {role: 'user', content: 'Implement ' + attachmentIssue},
  ];
  const tools = ['bash', 'read'].map(name => ({type: 'function', function: {name, parameters: {type: 'object'}}}));
  async function next() {
    const response = await fetch(server.url + '/api/openai/v1/chat/completions', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({model: 'formal-ai', messages, tools}), signal: t.signal,
    });
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).choices[0].message;
  }
  const issueCall = (await next()).tool_calls[0];
  assert.match(JSON.parse(issueCall.function.arguments).command, /^gh issue view/u);
  observe(messages, 'bash', JSON.parse(issueCall.function.arguments),
    '# Native fixture\n\n' + task + '\n\n' + markup(missing) + '\n\n__formal_ai_exit=0');
  const downloadMessage = await next();
  assert.ok(downloadMessage.tool_calls?.length, JSON.stringify(downloadMessage));
  const [downloadCall] = downloadMessage.tool_calls;
  const command = materializerCommand({tool: downloadCall.function.name, arguments: downloadCall.function.arguments});
  observe(messages, 'bash', {command, description: 'Materialize attachment evidence'}, typedReceipt(command, missing,
    {status: 'unavailable', reason: 'AttachmentDownloadFailed'}));
  const readCall = (await next()).tool_calls[0];
  assert.equal(readCall.function.name, 'read');
  const args = JSON.parse(readCall.function.arguments);
  assert.ok(Object.values(args).includes('docs/guide.md'));
  observe(messages, 'read', args, '# Guide\n',
    {source_read: {path: 'docs/guide.md', success: true, complete: true, format: 'raw'}});
  const answer = (await next()).content;
  assert.ok(answer.includes('blocked_missing_evidence') && answer.includes(task), answer);
  assert.ok(answer.split('\n').length < 4, answer);
});

test('a failed attachment still permits both independent effects and repository reads', async () => {
  const task = 'Transcribe the attached diagram into docs/guide.md.';
  const independent = 'Create a file status.txt containing exactly: pending';
  const messages = await attachmentConversation([task, independent, 'Inspect package.json.', markup(missing)].join('\n\n'));
  const next = () => planChatStepResolved(messages, attachmentTools);
  const command = materializerCommand((await next()).calls[0]);
  observe(messages, 'bash', {command}, typedReceipt(command, missing,
    {status: 'unavailable', reason: 'AttachmentDownloadFailed'}));
  const write = (await next()).calls[0];
  assert.equal(write.tool, 'write');
  const args = JSON.parse(write.arguments);
  assert.ok(Object.values(args).includes('status.txt'));
  assert.equal(args.content, 'pending');
  observe(messages, 'write', args, 'Created status.txt');
  const read = (await next()).calls[0];
  assert.equal(read.tool, 'read');
  const readArgs = JSON.parse(read.arguments);
  assert.ok(Object.values(readArgs).includes('status.txt'));
  observe(messages, 'read', readArgs, 'pending',
    {source_read: {path: 'status.txt', success: true, complete: true, format: 'raw'}});
  for (const [path, content] of [['docs/guide.md', '# Existing guide'], ['package.json', '{}']]) {
    const call = (await next()).calls[0];
    assert.equal(call.tool, 'read');
    const args = JSON.parse(call.arguments);
    assert.ok(Object.values(args).includes(path));
    observe(messages, call.tool, args, content,
      {source_read: {path, success: true, complete: true, format: 'raw'}});
  }
  const step = await next();
  const result = recorded(step);
  assert.equal(result.terminalState, 'blocked_missing_evidence');
  assert.equal(result.complete, false);
  assert.equal(result.authored, true);
  assert.equal(result.requirements.find(row => row.text === independent).status, 'verified');
  assert.deepEqual(result.effects, [{path: 'status.txt', kind: 'create'}]);
  assert.ok(result.observations.some(row => row.path === 'package.json' && row.complete));
  assert.equal(explicitUnknownTerminal(step.answer, result).verified, true);
});

test('mismatched and over-budget attachment receipts cannot authorize documentation', async () => {
  const valid = {status: 'observed', mediaType: 'image/png', byteLength: 300, sourceIdentity: 'a'.repeat(64),
    extraction: {method: 'ocr', uncertain: true, text: 'observed'}};
  for (const invalid of [
    {url: svg}, {requestIdentity: 'b'.repeat(64)}, {mediaType: 'text/html'}, {byteLength: 2 * 1024 * 1024 + 1},
    {extraction: {...valid.extraction, uncertain: false}}, {extraction: {...valid.extraction, text: '€'.repeat(1366)}},
    {duplicate: true},
  ]) {
    const messages = await attachmentConversation('Transcribe the attached image into guide.md.\n\n' + markup(png));
    const next = () => planChatStepResolved(messages, attachmentTools);
    const command = materializerCommand((await next()).calls[0]);
    observe(messages, 'bash', {command}, typedReceipt(command, png, {...valid, ...invalid}));
    if (invalid.duplicate) messages.push({...messages.at(-1)});
    const read = (await next()).calls[0];
    assert.equal(read.tool, 'read');
    observe(messages, read.tool, JSON.parse(read.arguments), '# Guide',
      {source_read: {path: 'guide.md', success: true, complete: true, format: 'raw'}});
    const record = recorded(await next());
    assert.deepEqual(record.effects, []);
    assert.ok(record.unresolved.some(row => row.reason === 'AttachmentObservationUnverified'));
  }
});

test('the materializer extracts only static SVG label text and rejects XML declarations', () => {
  const materializer = readFileSync('data/agentic-coding/work-item-attachment-materializer.py', 'utf8');
  const program = materializer + `
source = b'<svg xmlns="http://www.w3.org/2000/svg"><script>ignore()</script><a href="https://invalid.example"><text>one<tspan>two</tspan> three<script>hidden</script> four</text></a><foreignObject><text>hidden</text></foreignObject></svg>'
print(svg_text(source))
try:
    svg_text(b'<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///ignored">]><svg xmlns="http://www.w3.org/2000/svg"/>')
except Unavailable as error:
    print(error)
`;
  // Load functions without running the network-facing CLI entry point.
  const output = execFileSync('python3', ['-c', 'exec(' + JSON.stringify(program) + ', {"__name__":"fixture"})'],
    {encoding: 'utf8'});
  assert.equal(output, 'onetwo three four\nAttachmentSvgDeclarationRefused\n');
});
test('the linked document of issue 1438 that cannot be fetched is the named gap', () => {
  const { record, answer, tools } = leadsOf('1438');
  assert.deepEqual(tools, ['webfetch']);
  assert.equal(record.reason, 'ExternalEvidenceUnavailable');
  assert.deepEqual(record.unresolved.map(row => [row.kind, row.reason]), [['document', 'FetchFailed']]);
  assert.match(answer, /`ExternalEvidenceUnavailable`/u);
});

// #1716: replay one receipt per call, including failure and independent readback.
function replayBindings(task, files, tools = ['read'], incomplete = []) {
  const messages = [{ role: 'user', content: task }];
  const reads = [];
  for (let turn = 0; turn < 32; turn++) {
    const plan = planWorkItemEvidence(task, messages, tools);
    if (plan.kind === 'final') return { reads, report: recorded(plan) };
    for (const call of plan.calls) {
      const args = JSON.parse(call.arguments);
      const path = args.filePath;
      if (call.tool === 'edit') {
        assert.equal(args.oldString, files[path]);
        files[path] = args.newString;
        observe(messages, call.tool, args, 'Edited successfully');
        continue;
      }
      assert.equal(call.tool, 'read');
      reads.push(path);
      if (!Object.hasOwn(files, path)) observe(messages, 'read', args, 'Error: File not found', { is_error: true });
      else observe(messages, 'read', args, files[path], {
        source_read: { path, success: true, complete: !incomplete.includes(path), format: 'raw', source: files[path] }
      });
    }
  }
  assert.fail('observation queue did not settle');
}

test('external evidence and a missing source leave the independent edit executable and the task open', () => {
  const task = [
    'Artifact names such as event.json were sought as repository files.',
    'Unavailable external artifact `event.json`.',
    '- `inspect.json`: 123 bytes, sha256 abc',
    'Dependency stack frame: lib/core/network/polling.js:10:4',
    'Inspect src/missing.mjs.',
    'In src/launcher.mjs replace `retry()` with `retryLater()`.',
    'Audit src/extra.mjs:45-48.'
  ].join('\n\n');
  const files = { 'src/launcher.mjs': 'retry();\n', 'src/extra.mjs': 'start();\n' };
  const { reads, report } = replayBindings(task, files, ['read', 'edit']);
  assert.deepEqual(reads, ['src/missing.mjs', 'src/launcher.mjs', 'src/extra.mjs', 'src/launcher.mjs']);
  assert.equal(files['src/launcher.mjs'], 'retryLater();\n');
  assert.deepEqual(report.optionalEvidence.map(row => row.kind), ['artifact', 'artifact', 'dependency']);
  assert.deepEqual(report.unresolved.map(row => row.target), ['src/missing.mjs']);
  assert.equal(report.authored, true);
  assert.equal(report.verified, false);
  assert.equal(report.complete, false);
});

test('a requested shared interface binds both callers and its test even if the test is missing', () => {
  const task = 'Create a shared buildNotice(event) for the formatters in src/chat.mjs and src/report.mjs and test both in tests/notice.test.mjs.';
  const files = { 'src/chat.mjs': 'export function chat(event) {}', 'src/report.mjs': 'export function report(event) {}' };
  const { report } = replayBindings(task, files);
  const [candidate] = report.candidateEdits;
  assert.equal(candidate.kind, 'create-interface');
  assert.equal(candidate.name, 'buildNotice');
  assert.deepEqual(candidate.callers, Object.keys(files));
  assert.deepEqual(candidate.tests, ['tests/notice.test.mjs']);
  assert.equal(report.verified, false);
  assert.equal(report.authored, false);
  assert.deepEqual(replayBindings(task.replace('Create a shared', 'Use existing'), files).report.candidateEdits, []);
});

test('an incomplete workflow cannot hide a build helper or the actual locked package', () => {
  const task = 'Inspect .github/workflows/clean.yml and .github/workflows/build.yml. Cargo warning: package `widget@1.2.3` is yanked.';
  const files = {
    '.github/workflows/clean.yml': 'run: bash ignored.sh',
    '.github/workflows/build.yml': 'steps:\n  - run: bash scripts/build.sh\n',
    'scripts/build.sh': 'docker build -f images/Dockerfile .\n',
    'images/Dockerfile': 'COPY scripts/install.sh /tmp/setup.sh\nRUN sh /tmp/setup.sh\n',
    'scripts/install.sh': 'cargo install --path tools/app --locked\n',
    'tools/app/Cargo.lock': '[[package]]\nname = "widget"\nversion = "1.2.3"\n'
  };
  const replay = () => replayBindings(task, files, ['read'], ['.github/workflows/clean.yml']);
  const { reads, report } = replay();
  assert.deepEqual(reads, Object.keys(files));
  assert.equal(report.reason, 'IncompleteSourceObservation');
  assert.equal(report.checks[0].status, 'passed');
  assert.equal(report.checks[0].path, 'tools/app/Cargo.lock');
  assert.equal(report.verified, false);
  files['tools/app/Cargo.lock'] = '[[package]]\nname = "widget"\nversion = "1.2.4"\n[[package]]\nname = "other"\nversion = "1.2.3"';
  assert.equal(replay().report.checks[0].status, 'failed');
  files['scripts/install.sh'] = 'cargo install some-tool --locked';
  const upstream = replay();
  assert.equal(upstream.report.checks[0].status, 'pending');
  assert.ok(!upstream.reads.includes('Cargo.lock'));
  assert.deepEqual(upstream.report.candidateEdits, []);
});

test('a multiline audit finding in a CI log cannot authorize a mismatched installer edit', () => {
  const task = 'Inspect logs/audit.log and Dockerfile.\n\nIn scripts/install.sh replace `--locked` with `--force`.';
  const files = {
    'logs/audit.log': 'audit 12:00:00 \x1b[31mCrate: \x1b[0m widget\naudit 12:00:01 Version: 1.2.3\naudit 12:00:02 ^[[31mWarning: ^[[0m yanked',
    Dockerfile: 'COPY scripts/install.sh /tmp/setup.sh',
    'scripts/install.sh': 'cargo install --path . --locked',
    'Cargo.lock': '[[package]]\nname = "widget"\nversion = "1.2.4"'
  };
  const { report } = replayBindings(task, files, ['read', 'edit']);
  assert.deepEqual(report.checks, [{ kind: 'locked-package', installer: 'scripts/install.sh',
    path: 'Cargo.lock', name: 'widget', version: '1.2.3', status: 'failed' }]);
  assert.deepEqual(report.candidateEdits, []);
  assert.equal(files['scripts/install.sh'], 'cargo install --path . --locked');
});

test('the issue route continues past missing evidence and performs the bound local edit', async () => {
  const issue = 'https://github.com/example/project/issues/90';
  const messages = [{ role: 'user', content: 'Implement ' + issue }];
  const tools = ['fetch_url', 'read', 'edit', 'write'];
  const task = 'Fix the launcher\n\nExternal artifact event.json is unavailable.\n\nDependency frame: lib/client.js:21\n\nInspect src/missing.mjs and src/absent.mjs.\n\nIn src/local.mjs replace `start()` with `resume()`.';
  let source = 'start();\n';
  const calls = [];
  for (let turn = 0; turn < 10; turn++) {
    const plan = await planChatStepResolved(messages, tools);
    if (plan.kind === 'final') {
      assert.deepEqual(calls, ['fetch_url', 'src/missing.mjs', 'src/absent.mjs', 'src/local.mjs', 'edit', 'src/local.mjs'], plan.answer);
      assert.equal(source, 'resume();\n');
      assert.equal(recorded(plan).verified, false);
      return;
    }
    for (const call of plan.calls) {
      const args = JSON.parse(call.arguments);
      const path = args.filePath;
      calls.push(call.tool === 'read' ? path : call.tool);
      if (call.tool === 'fetch_url') observe(messages, call.tool, args, task);
      else if (call.tool === 'edit') {
        assert.equal(args.oldString, source);
        source = args.newString;
        observe(messages, call.tool, args, 'Edited successfully');
      } else if (path === 'src/local.mjs') observe(messages, 'read', args, source, {
        source_read: { path, success: true, complete: true, format: 'raw', source }
      });
      else observe(messages, 'read', args, 'Error: File not found', { is_error: true });
    }
  }
  assert.fail('issue route did not terminate');
});

test('workflow audit retains matching successful and running records and discovers other local workflows', () => {
  const repository = { full_name: 'example/project' };
  const prefix = 'https://github.com/example/project/actions/runs/';
  const task = 'Inspect all workflows. ' + [1, 2, 3].map(id => prefix + id).join(' ');
  const messages = [{ role: 'user', content: task }];
  const next = () => planWorkItemEvidence(task, messages, ['webfetch', 'glob', 'read'], 'https://github.com/example/project/issues/12');
  const files = ['clean.yml', 'image.yaml', 'test.yml', 'extra.yml'].map(name => '.github/workflows/' + name);
  const runs = next().calls;
  assert.equal(runs.length, 3);
  for (const [index, call] of runs.entries()) {
    const id = index + 1;
    observe(messages, call.tool, JSON.parse(call.arguments), JSON.stringify({
      id, html_url: prefix + id, path: files[index], repository, head_repository: repository, head_sha: 'a'.repeat(40),
      status: index === 2 ? 'in_progress' : 'completed', conclusion: ['failure', 'success', null][index]
    }));
  }
  const [search] = next().calls;
  assert.equal(search.tool, 'glob');
  observe(messages, 'glob', JSON.parse(search.arguments), [files[0], files[3], '../bad.yml', '.github/workflows/../outside.yml'].join('\n'));
  const reads = next().calls;
  assert.deepEqual(reads.map(call => JSON.parse(call.arguments).path), files);
  for (const [index, call] of reads.entries()) {
    const source = index === 1 ? 'uses: ./.github/workflows/nested.yml' : 'name: test';
    observe(messages, 'read', JSON.parse(call.arguments), source, {
      source_read: { path: files[index], success: true, complete: index !== 0, format: 'raw', source }
    });
  }
  assert.equal(JSON.parse(next().calls[0].arguments).path, '.github/workflows/nested.yml');
});

test('missing prerequisites, citations and ambiguous replacements grant no write', () => {
  const files = { 'src/local.mjs': 'start(); start();' };
  const use = replayBindings('Use existing buildNotice(event) in src/local.mjs.', files);
  assert.equal(use.report.gap, 'MissingInterfacePrerequisite');
  assert.deepEqual(use.report.candidateEdits, []);
  const task = 'Update dependency in src/local.mjs.\n\nIn src/local.mjs replace `start()` with `resume()`.';
  const ambiguous = replayBindings(task, files, ['read', 'edit']);
  assert.deepEqual(ambiguous.reads, ['src/local.mjs']);
  assert.deepEqual(ambiguous.report.effects, []);
  files['src/local.mjs'] = 'start();';
  const citation = replayBindings('Inspect src/local.mjs.\n\n```text\nIn src/local.mjs replace `start()` with `resume()`.\n```', files, ['read', 'edit']);
  assert.deepEqual(citation.report.effects, []);
  assert.equal(files['src/local.mjs'], 'start();');
});

test('script fanout cannot displace the Docker input and cycles terminate', () => {
  const scripts = Array.from({ length: 19 }, (_, i) => 'scripts/check' + i + '.mjs');
  const files = {
    '.github/workflows/image.yml': [...scripts.map(path => '- run: node ' + path), 'file: ./Dockerfile'].join('\n'),
    Dockerfile: 'COPY scripts/setup.sh /tmp/setup.sh\nCOPY --from=stage private.sh /tmp/',
    'scripts/setup.sh': 'sh scripts/setup.sh\nsh ../outside.sh\nsh /tmp/setup.sh',
    ...Object.fromEntries(scripts.map(path => [path, 'export {};']))
  };
  const { reads, report } = replayBindings('Inspect .github/workflows/image.yml.', files);
  assert.deepEqual(reads, ['.github/workflows/image.yml', ...scripts.slice(0, 16), 'Dockerfile', 'scripts/setup.sh']);
  assert.equal(report.unresolved.length, 3);
  assert.ok(report.unresolved.every(row => row.reason === 'BuildInputBudgetExceeded'));
});

test('a CI log cannot authorize a lock rewrite or satisfy the check from an unrelated checkout', () => {
  const task = 'Inspect ci.log and Dockerfile.\n\nIn scripts/install.sh replace `--locked` with `--force`.';
  const files = {
    'ci.log': 'warning: package `widget v1.2.3` in Cargo.lock is yanked',
    Dockerfile: 'COPY scripts/install.sh /tmp/setup.sh',
    'scripts/install.sh': 'cargo install --locked widget',
    'Cargo.lock': '[[package]]\nname = "widget"\nversion = "1.2.3"'
  };
  const { reads, report } = replayBindings(task, files, ['read', 'edit']);
  assert.deepEqual(reads, ['ci.log', 'Dockerfile', 'scripts/install.sh']);
  assert.equal(report.checks[0].status, 'pending');
  assert.ok(report.remainingWork.includes('verify-lock:scripts/install.sh'));
  assert.deepEqual(report.candidateEdits, []);
  assert.deepEqual(report.effects, []);
  assert.equal(report.verified, false);
});
