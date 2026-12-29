import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { buildAgentTuiLaunch } from 'agent-commander';
import { openTerminal } from 'command-stream';
import { promptAfterFor } from './client-contract.mjs';

const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const question = 'What would you like to report? Select one or more.';
const receipt = 'Filed the issue on GitHub:';
const issueUrl = required('ISSUE819_REPORT_URL');
const options = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
const summary = options.join(', ');
const withoutWhitespace = (text) => text.replace(/\s+/gu, '');
const finalReceipt = withoutWhitespace(receipt + issueUrl);
const debug = process.env.FORMAL_AI_OPENCODE_TEST_DEBUG === '1';
const standalone = process.env.ISSUE819_OPENCODE_STANDALONE === '1';
const debugArgs = debug ? ['--log-level', standalone ? 'debug' : 'DEBUG'] : [];
const timeoutMilliseconds = Number(process.env.ISSUE819_TUI_TIMEOUT_MILLISECONDS ?? '120000');
if (!Number.isSafeInteger(timeoutMilliseconds) || timeoutMilliseconds <= 0) {
  throw new Error('ISSUE819_TUI_TIMEOUT_MILLISECONDS must be a positive integer');
}
const executable = required('ISSUE819_TUI_EXECUTABLE');
const workingDirectory = required('ISSUE819_TUI_CWD');
const path = required('ISSUE819_TUI_PATH');
const launch = standalone ? {
  file: executable,
  cwd: workingDirectory,
  args: ['--standalone', ...debugArgs],
  env: { ...process.env, PATH: path },
} : buildAgentTuiLaunch({
  tool: 'opencode',
  workingDirectory,
  executable,
  extraArgs: ['.', ...debugArgs],
  model: 'formal-ai/formal-ai',
  extraEnv: { PATH: path },
});
const terminal = await openTerminal({
  ...launch,
  artifactDirectory: required('ISSUE819_TUI_ARTIFACT_DIR'),
});
// Forward the emulator's terminal status replies to the child PTY.
const terminalReplies = terminal.terminal.onData((data) => {
  if (terminal.running) terminal.process.write(data);
});
const deadline = Date.now() + timeoutMilliseconds;

function logProcessTree() {
  // Capture before closing the PTY, when a stuck child still has its original parent.
  const result = spawnSync('ps', ['-e', '-o', 'pid=,ppid=,stat=,time=,comm='], {
    encoding: 'utf8',
    timeout: 1_000,
  });
  if (result.status !== 0) {
    process.stderr.write('OpenCode process snapshot unavailable\n');
    return;
  }
  const processes = result.stdout.trim().split('\n').map(line => line.trim())
    .map(line => ({ line, ids: line.split(/\s+/u, 2).map(Number) }));
  // The PTY adapter runs a host subprocess and does not expose the client PID.
  const pending = [process.pid];
  process.stderr.write('OpenCode process snapshot (PID PPID STAT CPU-TIME COMMAND)\n');
  for (const pid of pending) {
    const processRow = processes.find(({ ids }) => ids[0] === pid);
    if (processRow) process.stderr.write(`${processRow.line}\n`);
    pending.push(...processes.filter(({ ids }) => ids[1] === pid).map(({ ids }) => ids[0]));
  }
}
function visibleText() {
  const { rows, buffer: { active } } = terminal.terminal;
  const lines = [];
  for (let row = 0; row < rows; row += 1) {
    lines.push(active.getLine(active.viewportY + row)?.translateToString(true) ?? '');
  }
  return lines.join('\n');
}

async function waitForScreen(marker, matches = (screen) => screen.includes(marker)) {
  while (terminal.running && Date.now() < deadline) {
    if (await matches(visibleText())) return;
    await delay(50);
  }
  throw new Error(`OpenCode report did not display ${JSON.stringify(marker)} before exit or deadline`);
}

async function sendUntilScreen(ready, marker, input, matches = (screen) => screen.includes(marker)) {
  let nextAttempt = 0;
  await waitForScreen(marker, async (screen) => {
    if (matches(screen)) return true;
    // Input can arrive while a tab is changing. Retry while the same
    // screen is still visible and has not acknowledged the key.
    if (Date.now() >= nextAttempt && screen.includes(ready)) {
      nextAttempt = Date.now() + 1_000;
      if (debug) process.stderr.write(`OpenCode report input ${input.key ?? input.text} while displaying ${JSON.stringify(ready)}\n`);
      await terminal.send(input);
    }
    return false;
  });
}

let capture;
try {
  // OpenCode can redraw only the changed cells, so the raw ANSI stream may
  // never contain a complete label even after the visible option changes.
  const prompt = promptAfterFor('opencode');
  if (standalone) {
    // The v2 prompt renders before its private server loads the configured model.
    await waitForScreen('Build · Formal AI Symbolic Production');
  } else {
    await waitForScreen('Ask anything', (screen) => prompt.test(screen));
  }
  await terminal.send({ text: 'Report', key: 'ENTER' });
  await waitForScreen(question);
  for (const [index, option] of options.entries()) {
    await sendUntilScreen(`[ ] ${option}`, `[✓] ${option}`, { text: String(index + 1) });
  }
  await sendUntilScreen(`[✓] ${options.at(-1)}`, summary, { key: 'TAB' });
  // The tool preview can show the URL early, and the final reply can wrap it.
  await sendUntilScreen('enter submit', `${receipt} ${issueUrl}`, { key: 'ENTER' }, (screen) => withoutWhitespace(screen).includes(finalReceipt));
  await terminal.send({ key: 'CTRL_D' });
  await Promise.race([terminal.exited, delay(1_000, undefined, { ref: false })]);
} catch (error) {
  if (debug) logProcessTree();
  throw error;
} finally {
  terminalReplies.dispose();
  capture = await terminal.close({ timeoutMilliseconds: 2_000 });
}

const rendered = capture.transcript;
for (const expected of [
  'Report',
  question,
  ...options.map(option => `[✓] ${option}`),
  summary,
]) {
  if (!rendered.includes(expected)) {
    throw new Error(
      `report TUI transcript omitted ${JSON.stringify(expected)}\n${rendered}`,
    );
  }
}
if (!withoutWhitespace(rendered).includes(finalReceipt)) {
  throw new Error(`report TUI transcript omitted the final receipt for ${issueUrl}\n${rendered}`);
}
process.stdout.write(`${rendered}\n`);
