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
const options = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
const summary = options.join(', ');
const withoutWhitespace = (text) => text.replace(/\s+/gu, '');
const finalReceipt = withoutWhitespace(receipt + issueUrl);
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

let capture;
try {
  // OpenCode can redraw only the changed cells, so the raw ANSI stream may
  // never contain a complete label even after the visible option changes.
  await waitForScreen('Ask anything...');
  await terminal.send({ text: 'Report', key: 'ENTER' });
  await waitForScreen(question);
  for (const [index, option] of options.entries()) {
    const checked = `[✓] ${option}`;
    let nextAttempt = 0;
    await waitForScreen(checked, async (screen) => {
      if (screen.includes(checked)) return true;
      // Input can arrive while a tab is changing. Retry only while the option
      // still appears unchecked to avoid toggling an acknowledged selection.
      if (Date.now() >= nextAttempt && screen.includes(`[ ] ${option}`)) {
        nextAttempt = Date.now() + 1_000;
        await terminal.send({ text: String(index + 1) });
      }
      return false;
    });
  }
  await terminal.send({ key: 'TAB' });
  await waitForScreen(summary);
  await terminal.send({ key: 'ENTER' });
  // The tool preview can show the URL early, and the final reply can wrap it.
  await waitForScreen(receipt + ' ' + issueUrl, (screen) => withoutWhitespace(screen).includes(finalReceipt));
  await terminal.send({ key: 'CTRL_D' });
  await Promise.race([terminal.exited, delay(1_000, undefined, { ref: false })]);
} finally {
  capture = await terminal.close({ timeoutMilliseconds: 2_000 });
}

const rendered = capture.transcript;
for (const expected of [
  'Report',
  question,
  'select all that apply',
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
