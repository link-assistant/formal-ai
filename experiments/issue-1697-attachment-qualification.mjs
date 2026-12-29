// Real Agent and OpenCode requests against the JavaScript server. Only issue
// retrieval is stubbed. Both public attachments are downloaded by each client.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { startServer } from '../js/server/main.mjs';
import { loadConversationContext } from '../js/server/conversations.mjs';
import { planChatStepResolved } from '../js/agentic/planner.mjs';
import { plainText } from '../js/agentic/content.mjs';
import { workItemRecordOf } from '../js/agentic/work_item_report.mjs';
import { replayedWorkItemRecord } from '../scripts/work-item-qualification/trace-oracle.mjs';

const issue = 'https://github.com/link-assistant/formal-ai/issues/999999';
const fixtureUrls = {
  png: 'https://github.com/user-attachments/assets/47e021de-a258-43b7-8085-ad81f1a3cb0d',
  svg: 'https://github.com/user-attachments/assets/d5a41657-8ea0-4c50-bca1-b6ca1cd54365',
  unavailable: 'https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000',
};
const fixtureIdentities = {
  png: '19cc04d3c6d50d6ab66944baa68f3c42646ac621d7894f13b2feacfafad0ab5b',
  svg: '1f6a7b2f30b0d566fc73333060a549f6172d5900f32baacbf42e406cc2dd797a',
};
const cases = process.argv.slice(2);
const bindingsOnly = cases[0] === '--bindings-only';
if (bindingsOnly) cases.shift();
const clients = cases.length ? cases : ['agent', 'opencode'];
assert(clients.every(client => client === 'agent' || client === 'opencode'));
const artifacts = mkdtempSync(join(tmpdir(), 'formal-ai-1697-qualification-'));
console.log('Qualification artifacts ' + artifacts);
const bin = join(artifacts, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'gh'), `#!/bin/sh
if [ "$(pwd -P)" != "$FORMAL_AI_QUALIFICATION_WORKSPACE" ]; then
  exit 2
fi
if [ "$1" = issue ] && [ "$2" = view ] && [ "$3" = "${issue}" ]; then
  case "$7" in
    .title) printf '# Qualification fixture\\n' ;;
    .body) cat "$FORMAL_AI_QUALIFICATION_FIXTURE" ;;
    *) exit 2 ;;
  esac
else
  exit 2
fi
`, {mode: 0o700});

function run(client, args, env, cwd, log) {
  const fd = openSync(log, 'w');
  const child = spawn(client, args, {env, cwd, stdio: ['ignore', fd, fd]});
  closeSync(fd);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (status === 0 && signal === null) resolve();
      else reject(new Error(`${client} exited with ${status ?? signal}. See ${log}`));
    });
  });
}

async function terminalRecord(dialog) {
  const prompt = 'Implement ' + issue;
  const files = readdirSync(dialog).filter(name => /^[A-Za-z0-9_-]+\.lino$/u.test(name));
  const contexts = files.map(file => loadConversationContext(file.slice(0, -5), {FORMAL_AI_DIALOG_LOG_DIR: dialog}))
    .filter(context => context.messages.some(message => message.role === 'user'
      && [prompt, JSON.stringify(prompt)].includes(plainText(message.content))));
  assert.equal(contexts.length, 1, 'one captured dialog for the work item');
  const [context] = contexts;
  const answer = plainText([...context.messages].reverse().find(
    message => message.role === 'assistant' && !message.tool_calls?.length)?.content);
  assert(answer, 'actual final answer');
  const record = await replayedWorkItemRecord(context.server_logs.at(-1), answer, planChatStepResolved, workItemRecordOf);
  return {answer, record, messages: context.messages};
}

const failures = [];
for (const client of clients) {
  const kinds = bindingsOnly ? ['bindings'] : ['png', 'svg', 'unavailable', 'text', 'bindings'];
  for (const kind of kinds) {
    const root = join(artifacts, client, kind);
    const cwd = join(root, 'work');
    const dialog = join(root, 'dialog');
    const log = join(root, 'client.log');
    const fixture = join(root, 'issue.md');
    mkdirSync(join(cwd, 'docs'), {recursive: true});
    mkdirSync(dialog);
    execFileSync('git', ['init', '--quiet'], {cwd});
    const guide = join(cwd, 'docs', 'guide.md');
    const initial = '# Guide\n\nExisting content.\n';
    const independent = 'Create a file status.txt containing exactly: pending';
    const repositoryRead = 'Inspect package.json.';
    const statusPath = join(cwd, 'status.txt');
    const transcription = 'Transcribe the attached image into docs/guide.md.';
    writeFileSync(guide, initial);
    writeFileSync(join(cwd, 'package.json'), '{}\n');
    const attachment = fixtureUrls[kind];
    writeFileSync(fixture, attachment
      ? [transcription, '![Fixture](' + attachment + ')', ...(kind === 'unavailable' ? [independent, repositoryRead] : [])].join('\n\n')
      : independent);
    if (kind === 'bindings') {
      mkdirSync(join(cwd, 'src'));
      writeFileSync(join(cwd, 'src', 'local.mjs'), 'start();\n');
      writeFileSync(join(cwd, 'src', 'other.mjs'), 'export function report(event) {}\n');
      mkdirSync(join(cwd, '.github', 'workflows'), {recursive: true});
      writeFileSync(join(cwd, '.github/workflows/image.yml'), '- run: docker build .\n');
      writeFileSync(join(cwd, 'Dockerfile'), 'COPY install.sh /tmp/install.sh\nRUN sh /tmp/install.sh\n');
      writeFileSync(join(cwd, 'install.sh'), 'cargo install --locked --path ./\n');
      writeFileSync(join(cwd, 'Cargo.lock'), '[[package]]\nname = "widget"\nversion = "1.2.3"\n');
      writeFileSync(fixture, [
        'Inspect .github/workflows/image.yml. Warning: package widget@1.2.3 is yanked.',
        'Unavailable external artifact event.json.',
        'Dependency stack frame: lib/client.js:21',
        'Create a shared buildNotice(event) for src/local.mjs and src/other.mjs.',
        'In src/local.mjs replace `start()` with `resume()`.',
      ].join('\n\n'));
    }
    const serverEnv = {...process.env, FORMAL_AI_DIALOG_LOG_DIR: dialog, FORMAL_AI_SOURCE_USAGE_RUST_GRAMMAR: 'false',
      FORMAL_AI_MEMORY_PATH: join(root, 'memory.lino')};
    const {server, url} = await startServer({agentMode: true, env: serverEnv});
    try {
      const config = JSON.stringify({provider:{formalai:{
        name: 'Formal AI', npm: '@ai-sdk/openai-compatible',
        options: {baseURL: url + '/api/openai/v1', apiKey: 'local-qualification'},
        models: {'formal-ai': {name: 'Formal AI'}},
      }}, model: 'formalai/formal-ai', permission: 'allow'});
      const env = {...process.env, PATH: bin + delimiter + process.env.PATH, PWD: cwd,
        FORMAL_AI_QUALIFICATION_FIXTURE: fixture, FORMAL_AI_QUALIFICATION_WORKSPACE: cwd,
        FORMAL_AI_ATTACHMENT_OCR_LANGUAGES: 'rus',
        OPENCODE_CONFIG_CONTENT: config, LINK_ASSISTANT_AGENT_CONFIG_CONTENT: config,
        OPENCODE_DISABLE_AUTOUPDATE: 'true'};
      const prompt = 'Implement ' + issue;
      const args = client === 'agent'
        ? ['--model', 'formalai/formal-ai', '--permission-mode', 'auto', '-p', prompt]
        : ['run', '--dir', cwd, '--pure', '--model', 'formalai/formal-ai', '--format', 'json', prompt];
      await run(client, args, env, cwd, log);
      const {record, answer, messages} = await terminalRecord(dialog);
      const current = readFileSync(guide, 'utf8');
      if (kind === 'bindings') {
        assert.equal(readFileSync(join(cwd, 'src', 'local.mjs'), 'utf8'), 'resume();\n');
        assert.equal(record.checks[0].path, 'Cargo.lock');
        assert.equal(record.checks[0].status, 'passed');
        assert.equal(record.authored, true);
        assert.equal(record.verified, false);
        assert.equal(record.complete, false);
        assert.deepEqual(record.optionalEvidence.map(row => row.kind), ['artifact', 'dependency']);
        assert.deepEqual(record.candidateEdits.find(row => row.kind === 'create-interface').callers,
          ['src/local.mjs', 'src/other.mjs']);
      } else if (kind === 'text') {
        assert(!messages.some(message => message.tool_calls?.some(call => call.function.arguments.includes('FORMAL_AI_ATTACHMENT_V1'))));
        assert.equal(current, initial);
        assert.equal(readFileSync(statusPath, 'utf8'), 'pending');
      } else if (kind === 'unavailable') {
        assert.equal(current, initial);
        assert.equal(readFileSync(statusPath, 'utf8'), 'pending');
        assert.equal(record?.terminalState, 'blocked_missing_evidence');
        assert.ok(answer.includes('blocked_missing_evidence') && answer.includes(transcription));
        assert.equal(record.complete, false);
        assert.equal(record.blockedObligations[0].text, transcription);
        assert.deepEqual(record.blockedObligations[0].missingEvidence, [attachment]);
        assert.ok(record.observations.some(row => row.path === 'package.json' && row.complete));
        assert.ok(record.observations.every(row => row.kind !== 'attachment' || !row.complete));
      } else {
        assert.ok(current.startsWith(initial));
        assert.ok(current.includes(kind === 'png' ? 'OCR transcription (unverified)' : 'SVG text transcription'));
        const observed = record?.observations.find(row => row.kind === 'attachment');
        assert.equal(observed?.url, attachment);
        assert.equal(observed?.sourceIdentity, fixtureIdentities[kind]);
        assert.equal(observed?.extraction.uncertain, kind === 'png');
        assert.ok(current.includes(observed.extraction.text));
        assert.ok(current.includes('От знакомства до приглашения'));
        assert.equal(record.complete, true);
        assert(!existsSync(statusPath));
      }
      writeFileSync(join(root, 'result.json'), JSON.stringify({record, answer}, null, 2) + '\n');
      console.log(client + ' ' + kind + ' passed');
    } catch (error) {
      failures.push({client, kind, error});
      console.error(client + ' ' + kind, error);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }
}
assert.equal(failures.length, 0, 'all client fixtures must pass');
