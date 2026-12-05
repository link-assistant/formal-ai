import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
const v2Executable = process.env.ISSUE819_TUI_V2_EXECUTABLE;
const debugArgs = debug ? ['--log-level', v2Executable ? 'debug' : 'DEBUG'] : [];
const timeoutMilliseconds = Number(process.env.ISSUE819_TUI_TIMEOUT_MILLISECONDS ?? '120000');
if (!Number.isSafeInteger(timeoutMilliseconds) || timeoutMilliseconds <= 0) {
  throw new Error('ISSUE819_TUI_TIMEOUT_MILLISECONDS must be a positive integer');
}
const cwd = required('ISSUE819_TUI_CWD');
const extraEnv = { PATH: required('ISSUE819_TUI_PATH') };
const launch = v2Executable ? {
  file: v2Executable,
  args: ['--standalone', '--auto', '.', ...debugArgs],
  cwd,
  env: { ...process.env, ...extraEnv },
} : buildAgentTuiLaunch({
  tool: 'opencode',
  workingDirectory: cwd,
  executable: required('ISSUE819_TUI_EXECUTABLE'),
  extraArgs: ['.', ...debugArgs],
  model: 'formal-ai/formal-ai',
  extraEnv,
});
const artifactDirectory = required('ISSUE819_TUI_ARTIFACT_DIR');
const textOnly = process.env.ISSUE819_TUI_TEXT_ONLY === '1';
const terminal = await openTerminal({
  ...launch,
  artifactDirectory: textOnly ? undefined : artifactDirectory,
});
// Forward the emulator's terminal status replies to the child PTY.
const terminalReplies = terminal.terminal.onData((data) => {
  if (terminal.running) terminal.process.write(data);
});
const deadline = Date.now() + timeoutMilliseconds;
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
  if (v2Executable) {
    // The standalone UI can show its prompt before the configured model loads.
    await waitForScreen('the report prompt and Formal AI model', (screen) =>
      prompt.test(screen) && screen.includes('Formal AI Symbolic Production'));
    await terminal.send({ text: 'Report' });
    await waitForScreen('the echoed Report draft', (screen) => /(?:^|\n)\s*┃\s+Report\s*(?:\n|$)/u.test(screen));
    await terminal.send({ key: 'ENTER' });
  } else {
    await waitForScreen('Ask anything', (screen) => prompt.test(screen));
    await terminal.send({ text: 'Report', key: 'ENTER' });
  }
  await waitForScreen(question);
  for (const [index, option] of options.entries()) {
    await sendUntilScreen(`[ ] ${option}`, `[✓] ${option}`, { text: String(index + 1) });
  }
  await sendUntilScreen(`[✓] ${options.at(-1)}`, summary, { key: 'TAB' });
  // The tool preview can show the URL early, and the final reply can wrap it.
  await sendUntilScreen('enter submit', `${receipt} ${issueUrl}`, { key: 'ENTER' }, (screen) => withoutWhitespace(screen).includes(finalReceipt));
  await terminal.send({ key: 'CTRL_D' });
  await Promise.race([terminal.exited, delay(1_000, undefined, { ref: false })]);
} finally {
  terminalReplies.dispose();
  capture = await terminal.close({ timeoutMilliseconds: 2_000 });
  if (textOnly) {
    await mkdir(artifactDirectory, { recursive: true });
    await writeFile(join(artifactDirectory, 'transcript.txt'), `${capture.transcript}\n`);
  }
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
