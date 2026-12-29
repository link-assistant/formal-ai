// Probe the worker's taskInPromptCasing on the five-language cases that the
// Rust test `a_guide_task_keeps_the_prompt_spelling_in_every_language` pins.
import { createWorkerContext, evaluate } from '../../rust/tests/web/support/browser-runtime.mjs';
const casing = evaluate(createWorkerContext(), 'taskInPromptCasing');
for (const [prompt, task] of [
  ['How do I reset my Wi-Fi router?', 'reset my wi fi router'],
  ['Как пользоваться OBS для записи видео с экрана компьютера?', 'пользоваться obs для записи видео с экрана компьютера'],
  ['OBS का उपयोग कैसे करें?', 'obs का उपयोग'],
  ['如何 使用 OBS 录屏？', '使用 obs 录屏'],
  ['¿Cómo usar OBS para grabar la pantalla?', 'usar obs para grabar la pantalla'],
]) console.log(JSON.stringify(casing(prompt, task)));
