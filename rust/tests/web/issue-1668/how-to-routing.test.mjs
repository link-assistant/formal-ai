// Issue #1668: "Как пользоваться OBS для записи видео с экрана компьютера?"
// went to `list_dir` under Claude Code, because "компьютер" counted as a
// container scope. A how-to question names a kind of thing, not a folder here,
// so it must reach the wikiHow/web procedure lane. Verified guides keep the
// task as the user wrote it ("OBS", not "obs"). A JS-verified guide carries the
// `procedural_how_to_guide` link, so the agentic planner keeps it instead of
// asking the client to research again. Spanish imperatives are detected as
// Spanish, so capability-gap replies come back in Spanish.
import assert from 'node:assert/strict';
import test from 'node:test';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { planUnverifiedProcedureResearch } from '../../../../js/agentic/web_research.mjs';
import { composeRequestAnswer } from '../../../../js/server/request-context.mjs';
import { createWorkerContext, evaluate } from '../support/browser-runtime.mjs';

await installNodeHost(new WorkerHost());
const routing = await import('../../../../js/agentic/crate/capability_routing.mjs');
const { detect } = await import('../../../../js/agentic/crate/language.mjs');
const { normalizePrompt } = await import('../../../../js/agentic/crate/web_engine_core.mjs');

const HOW_TO = [
  'Как пользоваться OBS для записи видео с экрана компьютера?',
  'How do I use OBS to record my computer screen?',
  '¿Cómo usar OBS para grabar la pantalla del ordenador?',
  '如何使用OBS录制电脑屏幕？',
  'कंप्यूटर स्क्रीन रिकॉर्ड करने के लिए OBS का उपयोग कैसे करें?',
  // The machine-wide scope says where the procedure runs, in any word order.
  'How do I install OBS on my computer?',
  'Как установить OBS на моём компьютере?',
  '¿Cómo instalo OBS en mi ordenador?',
  '在我的电脑上如何安装OBS？',
  'कंप्यूटर पर OBS कैसे इंस्टॉल करें?',
];

test('how-to questions about a computer are procedures, not workspace listings', () => {
  for (const prompt of HOW_TO) {
    const decision = routing.routeDecision(prompt, ['Bash', 'Read', 'Grep']);
    assert.notEqual(decision.locus, 'workspace', `${prompt}: ${JSON.stringify(decision)}`);
    assert.notEqual(decision.outcome?.preferred, 'list_dir', `${prompt}: ${JSON.stringify(decision)}`);
    assert.ok(routing.asksForAProcedure(normalizePrompt(prompt)), prompt);
    assert.ok(!routing.hasContainerScope(normalizePrompt(prompt)), prompt);
  }
});

test('real container requests keep their workspace scope', () => {
  for (const prompt of ['Show the files in this folder', 'Покажи файлы на рабочем столе', 'How many files are in this folder?',
    'What files are on my computer?', 'मेरे कंप्यूटर पर कौन सी फ़ाइलें हैं?', '在我的电脑上有哪些文件？', 'How do I list files on my desktop?']) {
    assert.ok(routing.hasContainerScope(normalizePrompt(prompt)), prompt);
  }
  const listing = routing.routeDecision('Show the files in this folder', ['Bash']);
  assert.equal(listing.locus, 'workspace');
  assert.equal(listing.outcome.preferred, 'list_dir');
});

test('a verified guide is final; only the unverified link asks the client to research', () => {
  const messages = [{ role: 'user', content: HOW_TO[0] }];
  const verified = { intent: 'procedural_how_to', answer: '1. Step', evidence_links: ['response:procedural_how_to_guide'] };
  assert.equal(planUnverifiedProcedureResearch(messages, ['WebSearch', 'WebFetch'], verified), null);
  const unverified = { ...verified, evidence_links: ['response:procedural_how_to'] };
  assert.notEqual(planUnverifiedProcedureResearch(messages, ['WebSearch', 'WebFetch'], unverified), null);
});

test('worker guides use the verified link and keep the task in the prompt casing', () => {
  const context = createWorkerContext();
  assert.equal(evaluate(context, 'HOW_TO_GUIDE_RESPONSE_LINK'), 'response:procedural_how_to_guide');
  const casing = evaluate(context, 'taskInPromptCasing');
  assert.equal(casing(HOW_TO[0], 'пользоваться obs'), 'пользоваться OBS');
  assert.equal(casing('How to use OBS Studio?', 'use obs studio'), 'use OBS Studio');
  assert.equal(casing('unrelated', 'use obs'), 'use obs');
  assert.equal(casing('how to {task} it {k}', 'task it k'), 'task it k');
  assert.equal(casing('How to set up Wi-Fi on Node.js', 'set up wi fi on node js'), 'set up Wi-Fi on Node.js');
});

test('worker answers that carry an output projection still print readable links', () => {
  const encoded = 'https://ru.wikihow.com/%D0%9E%D0%91%D0%A1';
  const symbolic = { answer: `- wikihow → ${encoded}`, intent: 'procedural_how_to', thinking_steps: [], output_projection: { content: 'x', text: 'x' } };
  assert.equal(composeRequestAnswer([{ role: 'user', content: HOW_TO[0] }], symbolic).answer, '- wikihow → https://ru.wikihow.com/ОБС');
});

test('Spanish imperatives and wishes are detected as Spanish', () => {
  for (const prompt of ['Escriba un saludo en notes.txt', 'Quiero escribir un saludo en notes.txt', 'Escribe un saludo en notes.txt']) {
    assert.equal(detect(prompt), 'es', prompt);
  }
});

test('generic writing verbs require a file destination to request composition', () => {
  const advertised = ['write_file', 'read_file', 'compose_from_sources'];
  for (const prompt of [
    'Write a regular expression for a date',
    'Напиши регулярное выражение для даты',
    'तारीख के लिए रेगुलर एक्सप्रेशन लिखो',
    '写一个日期的正则表达式',
    'Escribe una expresión regular para una fecha',
  ]) {
    assert.ok(!routing.acts(prompt).includes('compose'), prompt);
  }
  for (const prompt of [
    'Write notes.txt',
    'Write a greeting to notes.txt',
    'Write a greeting in the file notes.txt',
    'Напиши приветствие в notes.txt',
    'notes.txt में एक अभिवादन लिखो',
    '把问候写入 notes.txt',
    'Escribe un saludo en notes.txt',
  ]) {
    assert.equal(routing.route(prompt, advertised).capability, 'write_file', prompt);
  }
  assert.equal(routing.route('Write the contents of notes.txt', advertised).capability, 'read_file');
  assert.equal(routing.route('Write an essay about rain', advertised).capability, 'compose_from_sources');
});

test('a path used as an example or input does not request a file write', () => {
  const advertised = ['write_file', 'read_file', 'compose_from_sources'];
  for (const prompt of [
    'Write a regex that matches foo.txt',
    'Write a regex for file foo.txt',
    'Write a regex that matches file foo.txt',
    'Write a regex for the entries in foo.txt',
    'Write a parser for the contents of foo.txt',
    'Write a Python function using input.csv',
    'Напиши выражение для foo.txt',
    'Напиши выражение для файла foo.txt',
    'foo.txt के लिए रेगुलर एक्सप्रेशन लिखो',
    'foo.txt में मौजूद तारीखों के लिए रेगुलर एक्सप्रेशन लिखो',
    '写一个匹配 foo.txt 的正则表达式',
    '写一个匹配文件 foo.txt 的正则表达式',
    'Escribe una expresión regular que coincida con foo.txt',
    'Escribe una expresión regular para el archivo foo.txt',
  ]) {
    assert.ok(!routing.acts(prompt).includes('compose'), prompt);
    assert.notEqual(routing.route(prompt, advertised).capability, 'write_file', prompt);
  }
  assert.ok(routing.acts('Write a regex that matches file foo.txt and save it to notes.txt').includes('compose'));
});
