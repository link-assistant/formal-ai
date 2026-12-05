import { setTimeout as delay } from 'node:timers/promises';
import { buildAgentTuiLaunch } from 'agent-commander';
import { openTerminal } from 'command-stream';

const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const question = 'What would you like to report? Select one or more.';
const receipt = 'Filed the issue on GitHub:';
const issueUrl = required('ISSUE819_REPORT_URL');
const debugArgs = process.env.FORMAL_AI_OPENCODE_TEST_DEBUG === '1' ? ['--log-level', 'DEBUG'] : [];
const timeoutMilliseconds = Number(process.env.ISSUE819_TUI_TIMEOUT_MILLISECONDS ?? '120000');
if (!Number.isSafeInteger(timeoutMilliseconds) || timeoutMilliseconds <= 0) {
  throw new Error('ISSUE819_TUI_TIMEOUT_MILLISECONDS must be a positive integer');
}
const launch = buildAgentTuiLaunch({
  tool: 'opencode',
  workingDirectory: required('ISSUE819_TUI_CWD'),
  executable: required('ISSUE819_TUI_EXECUTABLE'),
  extraArgs: ['.', ...debugArgs],
  model: 'formal-ai/formal-ai',
  extraEnv: {
    PATH: required('ISSUE819_TUI_PATH'),
  },
});
const terminal = await openTerminal({
  ...launch,
  artifactDirectory: required('ISSUE819_TUI_ARTIFACT_DIR'),
});
const deadline = Date.now() + timeoutMilliseconds;
async function sendAfterScreen(marker, input) {
  while (terminal.running && Date.now() < deadline) {
    const { rows, buffer: { active } } = terminal.terminal;
    for (let row = 0; row < rows; row += 1) {
      if (active.getLine(active.viewportY + row)?.translateToString(true).includes(marker)) {
        await terminal.send(input);
        return;
      }
    }
    await delay(50);
  }
  throw new Error(`OpenCode report did not display ${JSON.stringify(marker)} before exit or deadline`);
}

let capture;
try {
  // OpenCode can redraw only the changed cells, so the raw ANSI stream may
  // never contain a complete label even after the visible option changes.
  await sendAfterScreen('Ask anything...', { text: 'Report', key: 'ENTER' });
  await sendAfterScreen(question, { text: '1' });
  await sendAfterScreen('[✓] Harness log', { text: '2' });
  await sendAfterScreen('[✓] Server log', { text: '3' });
  await sendAfterScreen('[✓] GitHub issue', { text: '4' });
  await sendAfterScreen('[✓] Report to Formal AI', { key: 'TAB' });
  await sendAfterScreen('Harness log, Server log, GitHub issue, Report to Formal AI', { key: 'ENTER' });
  // The tool preview can show the URL before the final assistant reply.
  await sendAfterScreen(receipt, { key: 'CTRL_D' });
  await Promise.race([terminal.exited, delay(1_000, undefined, { ref: false })]);
} finally {
  capture = await terminal.close({ timeoutMilliseconds: 2_000 });
}

const rendered = capture.transcript;
for (const expected of [
  'Report',
  question,
  'select all that apply',
  '[✓] Harness log',
  '[✓] Server log',
  '[✓] GitHub issue',
  '[✓] Report to Formal AI',
  'Harness log, Server log, GitHub issue, Report to Formal AI',
  receipt,
  issueUrl,
]) {
  if (!rendered.includes(expected)) {
    throw new Error(
      `report TUI transcript omitted ${JSON.stringify(expected)}\n${rendered}`,
    );
  }
}
process.stdout.write(`${rendered}\n`);
