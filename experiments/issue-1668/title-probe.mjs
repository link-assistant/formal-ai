// Issue #1668: what title does the request-context title task give a session?
// Usage: node experiments/issue-1668/title-probe.mjs ["session text" ...]
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';

await installNodeHost(new WorkerHost());
const { generateChatTitle } = await import('../../js/agentic/crate/summarization_dialog.mjs');
const { detect } = await import('../../js/agentic/crate/language.mjs');
const prompts = process.argv.slice(2);
for (const prompt of prompts.length ? prompts : [
  'Как разгладить мятую бумагу?',
  'Как пользоваться OBS для записи видео с экрана компьютера?',
  'Fix the flaky test in src/parser.rs',
  'Привет',
  '如何煮米饭？',
]) console.log(JSON.stringify(prompt), '->', JSON.stringify(generateChatTitle([{ role: 'user', text: prompt }], detect(prompt))));
process.exit(0);
