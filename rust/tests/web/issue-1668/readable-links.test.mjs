// Issue #1668: agentic clients printed `https://ru.wikihow.com/%D1%85...` and
// `https://creativecommons.org/licenses/by-nc-sa/3.0/`. Links must read as
// `https://ru.wikihow.com/хорошо-покакать` and `.../by-nc-sa/3.0`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readableUrl, readableUrls } from '../../../../js/server/readable-url.mjs';
import { composeRequestAnswer } from '../../../../js/server/request-context.mjs';
import { renderThinkingSteps, thinkingStep } from '../../../../js/server/thinking.mjs';

const ENCODED = 'https://ru.wikihow.com/%D1%85%D0%BE%D1%80%D0%BE%D1%88%D0%BE-%D0%BF%D0%BE%D0%BA%D0%B0%D0%BA%D0%B0%D1%82%D1%8C';
const READABLE = 'https://ru.wikihow.com/хорошо-покакать';
const CITATION = `- wikihow → ${ENCODED} (CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0/)`;

test('non-ASCII percent-escapes decode; ASCII and invalid escapes stay encoded', () => {
  assert.equal(readableUrl(ENCODED), READABLE);
  assert.equal(readableUrl('https://x.org/a%20b%28c%29%2F?q=%D0'), 'https://x.org/a%20b%28c%29%2F?q=%D0');
  assert.equal(readableUrl('https://x.org/%FF%FE'), 'https://x.org/%FF%FE');
});

test('answers cite readable links and slash-free licence deeds, but code stays verbatim', () => {
  const code = '```\n' + ENCODED + '\n```';
  const composed = composeRequestAnswer([{ role: 'user', content: 'Как какать?' }], { answer: `${CITATION}\n\`${ENCODED}\`\n${code}`, intent: 'procedural_how_to', thinking_steps: [] });
  assert.equal(composed.answer, `- wikihow → ${READABLE} (CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0)\n\`${ENCODED}\`\n${code}`);
  assert.equal(readableUrls('[Отчёт](https://ru.wikipedia.org/wiki/%D0%9E%D1%82%D1%87%D1%91%D1%82)'), '[Отчёт](https://ru.wikipedia.org/wiki/Отчёт)');
  assert.equal(readableUrls('https://creativecommons.org/about/'), 'https://creativecommons.org/about/');
});

test('a worker answer with its CNL projection still cites readable links, but quoted file bytes stay verbatim', () => {
  // Every worker answer carries an `output_projection` (formal_ai_worker_solve.js),
  // so the projection is no reason to skip readable links; Rust's
  // `RequestContext::compose` rewrites the same answers. File bytes are quoted
  // in code, which `readableUrls` never touches.
  const projected = { answer: CITATION, intent: 'procedural_how_to', thinking_steps: [], output_projection: { content: CITATION, text: CITATION } };
  assert.ok(composeRequestAnswer([{ role: 'user', content: 'Как какать?' }], projected).answer.includes(READABLE));
  const quoted = '```\n' + ENCODED + '\n```';
  const fileBytes = { answer: quoted, intent: 'file_read', thinking_steps: [], output_projection: { content: quoted, text: quoted } };
  assert.equal(composeRequestAnswer([{ role: 'user', content: 'cat links.txt' }], fileBytes).answer, quoted);
});

test('reasoning traces show readable links', () => {
  const text = renderThinkingSteps([thinkingStep(0, 'compose_answer', CITATION, 'high', 'compose_answer')]);
  assert.ok(text.includes(READABLE), text);
  assert.ok(!text.includes('%D1%85'), text);
});
