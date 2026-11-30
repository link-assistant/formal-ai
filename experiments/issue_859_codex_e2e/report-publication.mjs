// Drive the stock Codex app server with a simulated human who approves only
// the fixture's confirmed report command. GitHub publication stays recorded.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';

const [workspace, sandbox, ...command] = process.argv.slice(2);
const app = spawn(command[0], command.slice(1), {stdio: ['pipe', 'pipe', 'inherit']});
const exited = once(app, 'exit');
const reply = message => app.stdin.write(JSON.stringify(message) + '\n');
const request = (id, method, params) => reply({id, method, params});
const prompts = ['Report issue', '3', '1'];
const expected = ['3. GitHub issue', '1. Both logs',
  'Filed the issue on GitHub: https://github.com/link-assistant/formal-ai/issues/9999'];
let threadId;
let current = 0;
let message = '';
let approved = false;

function startTurn() {
  console.log('Codex user: ' + prompts[current]);
  request(3 + current, 'turn/start', {
    threadId,
    input: [{type: 'text', text: prompts[current], text_elements: []}],
  });
}

try {
  request(1, 'initialize', {
    clientInfo: {name: 'formal_ai_release_fixture', title: 'Formal AI Release Fixture', version: '1'},
    capabilities: {experimentalApi: true},
  });
  for await (const line of createInterface({input: app.stdout, crlfDelay: Infinity})) {
    const event = JSON.parse(line);
    if (event.error) throw new Error(JSON.stringify(event.error));
    if (event.id === 1 && event.result) {
      reply({method: 'initialized'});
      request(2, 'thread/start', {cwd: workspace, sandbox, approvalPolicy: 'on-request'});
    } else if (event.id === 2 && event.result) {
      threadId = event.result.thread.id;
      startTurn();
    } else if (event.method === 'item/commandExecution/requestApproval') {
      const expectedCommand = ['formal-ai', 'report', 'create-issue', '--session', threadId,
        '--source', 'both', '--surface', 'agentic-cli', '--repo', 'link-assistant/formal-ai',
        '--title', 'Formal AI: `Report issue`', '--separate-context-links'];
      const parsedCommand = event.params.proposedExecpolicyAmendment;
      const valid = current === 2 && !approved && event.params.threadId === threadId
        && event.params.cwd === workspace && event.params.kind === 'command'
        && JSON.stringify(parsedCommand) === JSON.stringify(expectedCommand);
      reply({id: event.id, result: {decision: valid ? 'accept' : 'decline'}});
      assert.ok(valid, 'Unexpected Codex approval request: ' + JSON.stringify(event.params));
      approved = true;
      console.log('Codex requested approval for the confirmed report command.');
    } else if (event.id !== undefined && event.method) {
      reply({id: event.id, error: {code: -32601, message: 'Unexpected request in report fixture'}});
      throw new Error('Unexpected Codex request: ' + event.method);
    } else if (event.method === 'item/completed' && event.params.item.type === 'agentMessage') {
      message += event.params.item.text + '\n';
    } else if (event.method === 'turn/completed') {
      assert.equal(event.params.turn.status, 'completed');
      console.log(message.trim());
      assert.ok(message.includes(expected[current]), 'Missing Codex report response: ' + expected[current]);
      message = '';
      current++;
      if (current === prompts.length) break;
      startTurn();
    }
  }
  assert.equal(current, prompts.length, 'Codex stopped before the report receipt');
  assert.ok(approved, 'Codex did not request approval for publication');
} finally {
  app.stdin.end();
  if (app.exitCode === null) app.kill();
  await exited;
}
