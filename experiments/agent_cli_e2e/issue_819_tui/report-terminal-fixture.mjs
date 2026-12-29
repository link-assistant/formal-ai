#!/usr/bin/env node

process.stdin.setRawMode(true);
process.on('SIGTERM', () => {});

const redraw = (screen) => process.stdout.write('\u001b[2J\u001b[H' + screen.join('\r\n'));
process.stdout.write('\u001b[6n');

const reportOptions = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
let screen = 'terminal-query';
let terminalReply = '';
let selection = 0;
let ignoredReportKey = false;
let ignoredConfirmationKey = false;
let ignoredSubmitKey = false;
let receiptComplete = false;
process.stdin.on('data', chunk => {
  for (const key of chunk.toString()) {
    if (screen === 'terminal-query') {
      terminalReply += key;
      if (terminalReply === '\u001b[1;1R') {
        screen = 'prompt';
        redraw(['Ask anything…']);
      }
    } else if (screen === 'prompt' && key === '\r') {
      screen = 'options';
      redraw([
        'What would you like to report? Select one or more.',
        'select all that apply',
        ...reportOptions.map(option => `[ ] ${option}`),
      ]);
    } else if (screen === 'options' && key === String(selection + 1)) {
      if (key === '4' && !ignoredReportKey) {
        ignoredReportKey = true;
        continue;
      }
      selection += 1;
      process.stdout.write(`\u001b[${selection + 2};2H✓`);
    } else if (screen === 'options' && selection === reportOptions.length && key === '\t') {
      if (!ignoredConfirmationKey) {
        ignoredConfirmationKey = true;
        continue;
      }
      screen = 'confirm';
      redraw([reportOptions.join(', '), 'enter submit']);
    } else if (screen === 'confirm' && key === '\r') {
      if (!ignoredSubmitKey) {
        ignoredSubmitKey = true;
        continue;
      }
      screen = 'report';
      redraw([`Tool preview ${process.env.ISSUE819_REPORT_URL}`]);
      if (process.env.ISSUE819_TEST_PREVIEW_ONLY === '1') continue;
      setTimeout(() => redraw(['Filed the issue on GitHub:']), 100);
      setTimeout(() => {
        receiptComplete = true;
        const url = process.env.ISSUE819_REPORT_URL;
        process.stdout.write(`\r\n${url.slice(0, -4)}\r\n${url.slice(-4)}`);
      }, 250);
    } else if (screen === 'report' && key === '\u0004') {
      process.stdout.write(receiptComplete ? '\r\nShutdown requested' : '\r\nPremature shutdown');
      // The client remains alive until the PTY escalates to SIGKILL.
    }
  }
});
