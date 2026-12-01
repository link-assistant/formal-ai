// Issue #1677: which reply language would the bot pick for these texts?
// Uses detectProse, the JS mirror of crate::language::detect_prose.
import { detectProse } from '../../js/agentic/crate/language.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';

await installNodeHost(new WorkerHost());

const texts = process.argv.slice(2);
for (const text of texts.length ? texts : [
  'hi', 'hello', 'secret question', 'What is 2 + 2?', '@formal_ai_bot What is 2 + 2?',
  'formal: What is 2 + 2?', 'And 3 + 3?', 'Run this:\n```sh\necho hi\n```',
  'Write a hello world program in Python and give me the file',
  'Привет, напиши программу на Python', '¿Cuánto es 2 + 2?', '2 + 2 का उत्तर क्या है?', '二加二等于几？',
]) {
  const language = detectProse(text);
  console.log(JSON.stringify(text), '->', typeof language === 'object' && language ? language.slug ?? JSON.stringify(language) : String(language));
}
