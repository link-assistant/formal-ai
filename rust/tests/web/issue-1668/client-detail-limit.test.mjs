// Issue #1668: OpenCode's default "fewer than 4 lines ... unless user asks for
// detail" prompt replaced every wikihow answer with "Cannot satisfy output
// constraint". A how-to or lookup answer is the detail that clause allows.
import assert from 'node:assert/strict';
import test from 'node:test';
import { composeRequestAnswer } from '../../../../js/server/request-context.mjs';
import { renderThinkingSteps, thinkingStep } from '../../../../js/server/thinking.mjs';

const OPENCODE = 'You MUST answer concisely with fewer than 4 lines of text (not including tool use or code generation), unless user asks for detail.';
const GUIDE = '## Как какать\n1. Прислушивайтесь к своему организму.\n2. Расслабьтесь.\n3. Дышите ровно.\n### Источники\n- wikihow';
const compose = (prompt, intent, text = GUIDE, system = OPENCODE) =>
  composeRequestAnswer([{ role: 'system', content: system }, { role: 'user', content: prompt }], { answer: text, intent, thinking_steps: [] });

test('detail-seeking intents satisfy a client brevity limit that exempts detail', () => {
  for (const intent of ['procedural_how_to', 'concept_lookup', 'definition', 'search_statement_merge']) {
    const answer = compose('Как какать?', intent);
    assert.equal(answer.answer, GUIDE, intent);
    assert.ok(answer.thinking_steps.every(step => !step.detail.includes(':unmet:')), intent);
  }
});

test('multilingual "in detail" cues count as a detail request', () => {
  for (const prompt of ['Расскажи подробно о Rust.', 'Explícalo en detalle.', 'विस्तार से बताइए।', '请详细说明。', 'Please explain this in detail.']) {
    assert.equal(compose(prompt, 'agentic_final', 'a\nb\nc\nd').answer, 'a\nb\nc\nd', prompt);
  }
});

test('short-answer intents and limits without a detail exemption still refuse', () => {
  assert.match(compose('Show the result.', 'agentic_final', 'a\nb\nc\nd').answer, /Cannot satisfy output constraint/u);
  assert.match(compose('Как какать?', 'procedural_how_to', GUIDE, 'Answer with fewer than 4 lines.').answer, /Cannot satisfy output constraint/u);
});

test('request-constraint steps are narrated, not leaked as protocol records', () => {
  const steps = [
    thinkingStep(0, 'detect_language', 'ru', 'high', 'detect_language'),
    thinkingStep(1, 'request_constraint', `system[0]:output:applied:${OPENCODE}`, 'high', 'request_constraint'),
    thinkingStep(2, 'request_constraint', `system[0]:output:superseded:${OPENCODE}`, 'high', 'request_constraint'),
  ];
  const text = renderThinkingSteps(steps);
  assert.ok(!text.includes('request constraint'), text);
  assert.ok(!text.includes('system[0]'), text);
  assert.match(text, /Проверить указание клиента «You MUST answer concisely/u);
  assert.match(text, /Пропустить повторённое указание клиента/u);
});
