import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFile, chmod, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { captureAgentTui } from 'agent-commander';

import {
  promptAfterFor,
  promptInteractionsFor,
  startupInteractionsFor,
} from './client-contract.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
// Image/font export is optional; ordinary client readiness and PTY checks stay on.
const artifactTest = process.env.FORMAL_AI_FULL_TUI_REPLAY === 'run' ? test : test.skip;

test('report qualification follows incremental redraws and finalizes a lingering client', async () => {
  const workdir = await mkdtemp(join(tmpdir(), 'formal-ai-report-tui-'));
  try {
    const client = join(workdir, 'opencode');
    const artifacts = join(workdir, 'evidence');
    const issueUrl = 'https://example.invalid/issues/9999';
    await copyFile(join(directory, 'report-terminal-fixture.mjs'), client);
    await chmod(client, 0o755);
    const result = spawnSync(process.execPath, [join(directory, 'capture-report.mjs')], {
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        ...process.env,
        ISSUE819_REPORT_URL: issueUrl,
        ISSUE819_TUI_CWD: workdir,
        ISSUE819_TUI_EXECUTABLE: client,
        ISSUE819_TUI_PATH: process.env.PATH,
        ISSUE819_TUI_ARTIFACT_DIR: artifacts,
        ISSUE819_TUI_TIMEOUT_MILLISECONDS: '5000',
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const transcript = await readFile(join(artifacts, 'transcript.txt'), 'utf8');
    expect(transcript).toContain(`Tool preview ${issueUrl}`);
    expect(transcript).toContain('Filed the issue on GitHub:');
    expect(transcript).toContain('Shutdown requested');
    expect(transcript).not.toContain('Premature shutdown');
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }
}, 20_000);

test('a report preview without an assistant receipt fails with an opt-in process snapshot', async () => {
  const workdir = await mkdtemp(join(tmpdir(), 'formal-ai-report-preview-'));
  try {
    const client = join(workdir, 'opencode');
    const artifacts = join(workdir, 'evidence');
    const issueUrl = 'https://example.invalid/issues/9999';
    await copyFile(join(directory, 'report-terminal-fixture.mjs'), client);
    await chmod(client, 0o755);
    const result = spawnSync(process.execPath, [join(directory, 'capture-report.mjs')], {
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        ...process.env,
        FORMAL_AI_OPENCODE_TEST_DEBUG: '1',
        ISSUE819_TEST_PREVIEW_ONLY: '1',
        ISSUE819_REPORT_URL: issueUrl,
        ISSUE819_TUI_CWD: workdir,
        ISSUE819_TUI_EXECUTABLE: client,
        ISSUE819_TUI_PATH: process.env.PATH,
        ISSUE819_TUI_ARTIFACT_DIR: artifacts,
        ISSUE819_TUI_TIMEOUT_MILLISECONDS: '5000',
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/OpenCode process snapshot \(PID PPID STAT CPU-TIME COMMAND\)\n\d+\s+\d+\s+\S+/);
    expect(result.stderr).toContain('OpenCode report did not display "Filed the issue on GitHub:');
    expect(await readFile(join(artifacts, 'transcript.txt'), 'utf8')).toContain(`Tool preview ${issueUrl}`);
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }
}, 20_000);

test('Claude confirms only the remaining bypass-permissions prompt', () => {
  expect(startupInteractionsFor('claude')).toEqual([
    { after: 'Enter y/n:', text: 'y', key: 'ENTER' },
  ]);
});

test('Claude waits for the current interactive input prompt', () => {
  expect(promptAfterFor('claude')).toBe('$');
});

test('OpenCode waits for either spelling of the interactive input prompt', () => {
  expect('Ask anything…').toMatch(promptAfterFor('opencode'));
  expect('Ask anything...').toMatch(promptAfterFor('opencode'));
});

test('Codex submits once after model readiness, even when its footer arrives first', async () => {
  const prompt = 'Find archive folder on my desktop';
  const capture = await captureAgentTui({
    tool: 'codex', workingDirectory: directory, executable: process.execPath,
    prefixArgs: [join(directory, 'codex-startup-fixture.mjs')],
    skipDefaultSafetyFlags: true, interactions: promptInteractionsFor('codex', prompt),
    startupInteractions: startupInteractionsFor('codex'), timeoutMilliseconds: 5000,
  });
  expect(capture.exitCode).toBe(0);
  expect(capture.transcript).toContain('Submitted: ' + prompt);
  expect(capture.transcript).not.toContain('Prompt arrived while model was loading');
  expect(capture.interactionCount).toBe(3);
});

artifactTest('published adapter preserves ordered states and writes replay artifacts', async () => {
  const artifactDirectory = await mkdtemp(join(tmpdir(), 'formal-ai-tui-'));
  const capture = await captureAgentTui({
    tool: 'opencode',
    workingDirectory: directory,
    executable: process.execPath,
    prefixArgs: [join(directory, 'tui-fixture.mjs')],
    skipDefaultSafetyFlags: true,
    cols: 120,
    rows: 2,
    timeoutMilliseconds: 10000,
    artifactDirectory,
  });

  const states = [
    'User: Find archive folder on my desktop',
    'Tool: find "$HOME/Desktop" -type d',
    'Result: /tmp/Desktop/archive',
  ];
  let previous = -1;
  for (const state of states) {
    const index = capture.transcript.indexOf(state);
    expect(index).toBeGreaterThan(previous);
    expect(capture.transcript.split(state).length - 1).toBe(1);
    previous = index;
  }
  const finalFrame = capture.frames.at(-1);
  expect(finalFrame.lines.length).toBeGreaterThan(finalFrame.screen.length);
  expect(finalFrame.screen).not.toContain(states[0]);
  expect(finalFrame.screen).toContain(states.at(-1));
  for (const artifact of [
    'transcript.txt',
    'frames.json',
    'session.cast',
    'snapshot.svg',
    'recording.svg',
  ]) {
    expect(
      (await readFile(join(artifactDirectory, artifact))).length,
    ).toBeGreaterThan(0);
  }
  await rm(artifactDirectory, { recursive: true, force: true });
}, 30000);

test('published adapter sends text, control keys, and resize through its PTY', async () => {
  const capture = await captureAgentTui({
    tool: 'opencode',
    workingDirectory: directory,
    executable: process.execPath,
    prefixArgs: [join(directory, 'tui-input-fixture.mjs')],
    skipDefaultSafetyFlags: true,
    cols: 24,
    rows: 6,
    interactions: [
      {
        after: 'Choose reports',
        text: '123',
        key: 'TAB',
      },
      { key: 'ENTER' },
      { after: 'waiting-resize', resize: { cols: 40, rows: 10 } },
    ],
  });

  expect(capture.interactionCount).toBe(3);
  expect(capture.transcript).toContain('Submitted: 123');
  expect(capture.transcript).toContain('resized:40x10');
});

artifactTest('published adapter defaults to a faithful publishable replay bundle', async () => {
  const artifactDirectory = await mkdtemp(join(tmpdir(), 'formal-ai-tui-'));
  try {
    const capture = await captureAgentTui({
      tool: 'opencode',
      workingDirectory: directory,
      executable: process.execPath,
      prefixArgs: [join(directory, 'tui-fixture.mjs')],
      skipDefaultSafetyFlags: true,
      artifactDirectory,
      timeoutMilliseconds: 10000,
      artifactOptions: { borderRadius: 0 },
    });

    expect(capture.asciicast.header.width).toBe(80);
    expect(capture.asciicast.header.height).toBe(30);
    const recording = await readFile(
      join(artifactDirectory, 'recording.svg'),
      'utf8',
    );
    expect(recording).toContain('rx="0"');
    expect(recording).toContain('xml:space="preserve"');
    expect(recording).toContain('textLength=');
    expect(recording).toContain('lengthAdjust="spacingAndGlyphs"');
    expect(recording).toContain('@font-face');
    expect(recording).toContain('data:font/woff2;base64,');
    expect(recording).toContain('@keyframes');
    expect(recording).toContain('steps(1, end)');
    expect(recording).not.toContain('<animate');
    for (const svg of [
      recording,
      await readFile(join(artifactDirectory, 'snapshot.svg'), 'utf8'),
    ]) {
      const textRuns = [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/gu)];
      expect(textRuns.length).toBeGreaterThan(0);
      for (const [, text] of textRuns) {
        expect(text).not.toMatch(/^\s|\s$/u);
      }
    }
    expect(
      (await readFile(join(artifactDirectory, 'recording.gif')))
        .subarray(0, 6)
        .toString(),
    ).toBe('GIF89a');
  } finally {
    await rm(artifactDirectory, { recursive: true, force: true });
  }
}, 30000);

artifactTest('published adapter preserves partial replay artifacts after timeout', async () => {
  const artifactDirectory = await mkdtemp(join(tmpdir(), 'formal-ai-tui-'));
  try {
    let failure;
    try {
      await captureAgentTui({
        tool: 'opencode',
        workingDirectory: directory,
        executable: process.execPath,
        prefixArgs: [join(directory, 'tui-timeout-fixture.mjs')],
        skipDefaultSafetyFlags: true,
        timeoutMilliseconds: 250,
        artifactDirectory,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).toContain('timed out');
    expect(failure?.capture.transcript).toContain(
      'Waiting for a result that never arrives...',
    );
    expect(
      (await readFile(join(artifactDirectory, 'recording.svg'))).length,
    ).toBeGreaterThan(0);
  } finally {
    await rm(artifactDirectory, { recursive: true, force: true });
  }
}, 30000);
