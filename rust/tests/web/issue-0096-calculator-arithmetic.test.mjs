// Issue #96 (R125): non-NSFW calculator prompts are added to the Rust example
// and to the demo-dialog simulator seed so the chat demo can exercise the
// arithmetic path in all four supported languages (en, ru, zh, hi).

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { REPO_ROOT } from './support/browser-runtime.mjs';

test('R125: rust/examples/try_arithmetic.rs exists and is non-empty', () => {
  const path = join(REPO_ROOT, 'rust/examples/try_arithmetic.rs');
  assert.ok(existsSync(path), 'rust/examples/try_arithmetic.rs is missing');
  assert.ok(statSync(path).size > 0, 'rust/examples/try_arithmetic.rs is empty');
});

test('R125: rust/tests/fixtures/issue-1/demo-dialogs.lino has calculator dialog entries for all four languages', () => {
  const dialogs = readFileSync(join(REPO_ROOT, 'rust/tests/fixtures/issue-1/demo-dialogs.lino'), 'utf8');
  // The fixture contains at least four calculator dialogs, one per supported
  // language, all routed to the calculation intent.
  const calculationIntentMatches = [...dialogs.matchAll(/expected_intent\s+calculation/g)];
  assert.ok(
    calculationIntentMatches.length >= 4,
    `expected at least 4 calculation dialogs, found ${calculationIntentMatches.length}`,
  );
  // The four concrete entry names introduced by issue #96 must be present.
  for (const name of [
    'dialog_calculator_english',
    'dialog_calculator_russian',
    'dialog_calculator_chinese',
    'dialog_calculator_hindi',
  ]) {
    assert.ok(dialogs.includes(name), `demo-dialogs.lino is missing ${name}`);
  }
});

test('R125: the browser worker answers each calculator fixture as a calculation', async () => {
  const { createWorkerContext, evaluate, plain } = await import('./support/browser-runtime.mjs');
  const worker = createWorkerContext();
  await evaluate(worker, 'loadSeed()');
  const dialogs = readFileSync(join(REPO_ROOT, 'rust/tests/fixtures/issue-1/demo-dialogs.lino'), 'utf8');
  const requests = [...dialogs.matchAll(/^dialog_calculator_[a-z]+\n {2}greeting [^\n]+\n {2}request "([^"]+)"/gmu)].map((match) => match[1]);
  assert.equal(requests.length, 4, 'one calculator dialog per supported language');
  const results = {};
  for (const request of requests) {
    const answer = plain(await evaluate(worker, `solve(${JSON.stringify(request)}, [], {}, {}, [], {})`));
    assert.equal(answer.intent, 'calculation', `${request}: ${answer.content}`);
    results[request] = answer.content;
  }
  assert.deepEqual(Object.values(results).map((content) => /\b(64|4)\b/u.exec(content)?.[1]), ['64', '4', '4', '4'], JSON.stringify(results));
});

test('the calculator derives the balance from a stated rate, group size and delivered amounts', async () => {
  const { createWorkerContext, evaluate } = await import('./support/browser-runtime.mjs');
  const worker = createWorkerContext();
  await evaluate(worker, 'loadSeed()');
  const question = 'The keeper gives each of the birds four bowls of seed. ' +
    'In the morning she serves 8 bowls. At noon she hands out 12 bowls. ' +
    'How many bowls are left to serve if there are 9 birds?';
  const answer = await worker.solve(question, [], {}, {}, [], {});
  assert.equal(answer.intent, 'calculation');
  assert.match(answer.content, /= 16$/u);
  for (const changed of [
    question.replace('At noon she hands out 12 bowls', 'The shelf holds 12 bowls'),
    question.replace('she hands out 12 bowls', 'she never hands out 12 bowls'),
    question.replace('9 birds', '9 birds or 10 birds'),
  ]) {
    assert.equal(await evaluate(worker, `allocationBalanceExpression(${JSON.stringify(changed)})`), null);
  }
});

test('allocation vocabulary recognizes explicit outflows in the five registered languages', async () => {
  const { createWorkerContext, evaluate } = await import('./support/browser-runtime.mjs');
  const worker = createWorkerContext();
  await evaluate(worker, 'loadSeed()');
  for (const { language, cue } of [
    { language: 'en', cue: 'feeds' },
    { language: 'ru', cue: 'кормит' },
    { language: 'hi', cue: 'खिलाया' },
    { language: 'zh', cue: '喂给' },
    { language: 'es', cue: 'alimentó' },
  ]) {
    const start = await evaluate(worker, `allocationCue([${JSON.stringify(cue)}], 'allocation-outflow')?.start`);
    assert.equal(start, 0, language);
  }
});
