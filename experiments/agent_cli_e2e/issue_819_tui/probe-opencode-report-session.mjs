// Replay the report conversation through OpenCode's session API without a PTY.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const directory = process.env.ISSUE819_TUI_CWD;
const executable = process.env.ISSUE819_TUI_EXECUTABLE;
const issue = process.env.ISSUE819_REPORT_URL;
const options = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
const timeoutMilliseconds = Number(process.env.ISSUE819_TUI_TIMEOUT_MILLISECONDS ?? '75000');
const signal = AbortSignal.timeout(timeoutMilliseconds);
const server = spawn(executable, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
  cwd: directory,
  env: { ...process.env, PATH: process.env.ISSUE819_TUI_PATH },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const closed = once(server, 'close');

try {
  let endpoint;
  let startup = '';
  server.stdout.on('data', chunk => {
    startup += chunk;
    endpoint = startup.match(/http:\/\/127\.0\.0\.1:\d+/u)?.[0];
  });
  while (!endpoint) {
    if (server.exitCode !== null) throw new Error(`OpenCode stopped during startup: ${startup}`);
    await delay(50, undefined, { signal });
  }

  async function request(path, body) {
    const response = await fetch(endpoint + path, {
      signal,
      ...(body === undefined ? {} : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
    if (response.status !== 204) return response.json();
  }

  const { id } = await request('/session', { title: 'Formal AI report probe' });
  const session = `/session/${id}`;
  await request(`${session}/prompt_async`, {
    model: { providerID: 'formal-ai', modelID: 'formal-ai' },
    parts: [{ type: 'text', text: 'Report' }],
  });

  let question;
  while (!question) {
    const questions = await request('/question');
    question = questions.find(entry => entry.sessionID === id);
    if (!question) await delay(250, undefined, { signal });
  }
  const labels = question.questions[0].options.map(option => option.label);
  if (!options.every(option => labels.includes(option))) throw new Error(`Unexpected report options: ${labels}`);
  await request(`/question/${question.id}/reply`, { answers: [options] });
  console.log('The OpenCode API accepted all four report options.');

  let lastState;
  for (;;) {
    const messages = await request(`${session}/message`);
    const parts = messages.filter(message => message.info.role === 'assistant').flatMap(message => message.parts);
    const receipt = parts.find(part => part.type === 'text' && part.text.includes(`Filed the issue on GitHub: ${issue}`));
    const state = parts.filter(part => part.type === 'tool').map(part => `${part.tool} ${part.state.status}`).join(', ');
    if (state !== lastState) console.log(`Tool states: ${state}`);
    lastState = state;
    if (receipt) {
      console.log(receipt.text);
      break;
    }
    await delay(250, undefined, { signal });
  }
} finally {
  server.kill();
  if (!await Promise.race([closed.then(() => true), delay(1_000, false, { ref: false })])) {
    server.kill('SIGKILL');
  }
  await closed;
}
