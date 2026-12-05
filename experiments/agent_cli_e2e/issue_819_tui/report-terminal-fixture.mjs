#!/usr/bin/env node

process.stdin.setRawMode(true);
process.on('SIGTERM', () => {});

const redraw = (screen) => process.stdout.write('\u001b[2J\u001b[H' + screen.join('\r\n'));
redraw(['Ask anything...']);

const reportOptions = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
let screen = 'prompt';
let selection = 0;
process.stdin.on('data', chunk => {
  for (const key of chunk.toString()) {
    if (screen === 'prompt' && key === '\r') {
      screen = 'options';
      redraw([
        'What would you like to report? Select one or more.',
        'select all that apply',
        ...reportOptions.map(option => `[ ] ${option}`),
      ]);
    } else if (screen === 'options' && key === String(selection + 1)) {
      selection += 1;
      process.stdout.write(`\u001b[${selection + 2};2H✓`);
    } else if (screen === 'options' && selection === reportOptions.length && key === '\t') {
      screen = 'confirm';
      redraw([reportOptions.join(', ')]);
    } else if (screen === 'confirm' && key === '\r') {
      screen = 'report';
      redraw([`Tool preview ${process.env.ISSUE819_REPORT_URL}`]);
      setTimeout(() => redraw([
        'Filed the issue on GitHub:',
        process.env.ISSUE819_REPORT_URL,
      ]), 100);
    } else if (screen === 'report' && key === '\u0004') {
      process.stdout.write('\r\nShutdown requested');
      // The client remains alive until the PTY escalates to SIGKILL.
    }
  }
});
