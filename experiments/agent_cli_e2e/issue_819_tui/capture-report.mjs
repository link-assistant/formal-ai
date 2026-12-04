import { captureAgentTui } from 'agent-commander';

const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const question = 'What would you like to report? Select one or more.';
const issueUrl = required('ISSUE819_REPORT_URL');
const debugArgs = process.env.FORMAL_AI_OPENCODE_TEST_DEBUG === '1' ? ['--log-level', 'DEBUG'] : [];
const timeoutMilliseconds = Number(process.env.ISSUE819_TUI_TIMEOUT_MILLISECONDS ?? '120000');
if (!Number.isSafeInteger(timeoutMilliseconds) || timeoutMilliseconds <= 0) {
  throw new Error('ISSUE819_TUI_TIMEOUT_MILLISECONDS must be a positive integer');
}
const capture = await captureAgentTui({
  tool: 'opencode',
  workingDirectory: required('ISSUE819_TUI_CWD'),
  executable: required('ISSUE819_TUI_EXECUTABLE'),
  extraArgs: ['.', ...debugArgs],
  model: 'formal-ai/formal-ai',
  prompt: 'Report',
  promptAfter: 'Ask anything...',
  extraEnv: {
    PATH: required('ISSUE819_TUI_PATH'),
  },
  interactions: [
    {
      after: question,
      text: '1',
    },
    {
      after: '[✓] Harness log',
      text: '2',
    },
    {
      after: '[✓] Server log',
      text: '3',
    },
    {
      after: '[✓] GitHub issue',
      text: '4',
    },
    {
      after: '[✓] Report to Formal AI',
      key: 'TAB',
    },
    {
      after: 'Harness log, Server log, GitHub issue, Report to Formal AI',
      key: 'ENTER',
    },
  ],
  stopMarker: issueUrl,
  stopMarkerGraceMilliseconds: 1_000,
  timeoutMilliseconds,
  artifactDirectory: required('ISSUE819_TUI_ARTIFACT_DIR'),
});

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
  issueUrl,
]) {
  if (!rendered.includes(expected)) {
    throw new Error(
      `report TUI transcript omitted ${JSON.stringify(expected)}\n${rendered}`,
    );
  }
}
if (capture.interactionCount !== 7) {
  throw new Error('OpenCode did not reach the report multi-select interaction');
}
if (!capture.output.includes(issueUrl)) {
  throw new Error('OpenCode TUI ended before displaying the created issue URL');
}

process.stdout.write(`${rendered}\n`);
