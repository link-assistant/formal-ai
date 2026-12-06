#!/usr/bin/env node

process.stdin.setRawMode(true);
process.on('SIGTERM', () => {});

const redraw = (screen) => process.stdout.write('\u001b[2J\u001b[H' + screen.join('\r\n'));
process.stdout.write('\u001b[6n');

const standalone = process.argv.includes('--standalone');
const reportOptions = ['Harness log', 'Server log', 'GitHub issue', 'Report to Formal AI'];
let screen = 'terminal-query';
let terminalReply = '';
let draft = '';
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
        screen = standalone ? 'loading' : 'prompt';
        redraw(['Ask anything…', ...(standalone ? ['Big Pickle OpenCode'] : [])]);
        if (standalone) setTimeout(() => {
          screen = 'prompt';
          redraw(['Ask anything…', 'Formal AI Symbolic Production']);
        }, 200);
      }
    } else if (screen === 'loading') {
      throw new Error('Report input arrived while the model was loading');
    } else if (screen === 'prompt' && standalone && key !== '\r') {
      draft += key;
      redraw([`┃  ${draft}`, 'Formal AI Symbolic Production']);
    } else if (screen === 'prompt' && key === '\r') {
      if (standalone && draft !== 'Report') throw new Error('Report was not echoed before submission');
      screen = 'options';
      redraw([
        'What would you like to report? Select one or more.',
        standalone ? 'space selects' : 'select all that apply',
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
