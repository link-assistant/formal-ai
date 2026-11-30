// Issue #1666: the report's reproduction told the dialog three times. OpenCode
// sends a title-generation side request with its own system prompt, and every
// replayed assistant turn echoes the `reasoning_content` the stored reply never
// carried, so the exact-envelope overlap found nothing to share and appended
// the cumulative history again. Twin of
// rust/tests/unit/agentic-coding/issue_1666_reproduction.rs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  appendWithOverlap, sameTurn, threadKey, transcriptFromChunks,
} from '../../../../js/server/conversations.mjs';

const MAIN_PROMPT = 'You are opencode, an interactive CLI tool.\nRules follow.';
const TITLE_PROMPT = 'You are a title generator. You output ONLY a thread title.';
const system = (content) => ({ role: 'system', content });
const user = (content) => ({ role: 'user', content });
const assistant = (content) => ({ role: 'assistant', content });
const replayed = (content, reasoning) => ({ role: 'assistant', content, reasoning_content: reasoning });

const issue1666Requests = () => [
  [system(MAIN_PROMPT), user('Привет'), assistant('Здравствуйте! Чем могу помочь?')],
  [system(TITLE_PROMPT), user('Generate a title for this conversation:\n'), user('Привет'), assistant('Привет')],
  [
    system(MAIN_PROMPT), user('Привет'), replayed('Здравствуйте! Чем могу помочь?', 'Прочитать запрос.'),
    user('Как какать?'), assistant('Как какать: …'),
  ],
  [
    system(MAIN_PROMPT), user('Привет'), replayed('Здравствуйте! Чем могу помочь?', 'Прочитать запрос.'),
    user('Как какать?'), { role: 'assistant', content: [{ type: 'text', text: 'Как какать: …' }] },
    user('Отправь отчёт об ошибке.'), assistant('Задам пару коротких вопросов.'),
  ],
];

describe('a reported dialog told once per thread', () => {
  it('keeps each turn once and lets the side request follow the conversation', () => {
    assert.deepEqual(transcriptFromChunks(issue1666Requests()), [
      system(MAIN_PROMPT), user('Привет'), assistant('Здравствуйте! Чем могу помочь?'),
      user('Как какать?'), assistant('Как какать: …'),
      user('Отправь отчёт об ошибке.'), assistant('Задам пару коротких вопросов.'),
      system(TITLE_PROMPT), user('Generate a title for this conversation:\n'), user('Привет'), assistant('Привет'),
    ]);
  });

  it('continues the last thread with requests that carry no system prompt', () => {
    assert.deepEqual(transcriptFromChunks([
      [user('one'), assistant('1')],
      [user('two'), assistant('2')],
      [system(TITLE_PROMPT), user('title?'), assistant('t')],
      [user('again'), assistant('a')],
    ]), [
      user('one'), assistant('1'), user('two'), assistant('2'),
      system(TITLE_PROMPT), user('title?'), assistant('t'), user('again'), assistant('a'),
    ]);
    assert.deepEqual(transcriptFromChunks([]), []);
  });

  it('names a thread by the first line of its system prompt', () => {
    assert.equal(threadKey([system(MAIN_PROMPT)]), 'You are opencode, an interactive CLI tool.');
    assert.equal(threadKey([{ role: 'Developer', content: [{ type: 'text', text: '\n  Be brief.\nMore' }] }]), 'Be brief.');
    assert.equal(threadKey([user('Привет'), system(MAIN_PROMPT)]), null);
    assert.equal(threadKey([]), null);
    assert.equal(threadKey([{ role: 'system', content: [{ type: 'image_url' }] }]), null);
  });

  it('treats a replayed turn as the same turn, but not a different answer', () => {
    assert.ok(sameTurn(assistant('Здравствуйте!'), replayed('Здравствуйте!', 'Прочитать запрос.')));
    assert.ok(sameTurn(user('Привет'), user([{ type: 'text', text: 'При' }, { type: 'text', text: 'вет' }])));
    assert.ok(!sameTurn(assistant('Привет'), user('Привет')));
    assert.ok(!sameTurn(assistant('Привет'), assistant('Пока')));
    assert.ok(!sameTurn(
      user([{ type: 'image_url', image_url: { url: 'a' } }]),
      user([{ type: 'image_url', image_url: { url: 'b' } }]),
    ));
    const call = (argumentsText) => ({
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'bash', arguments: argumentsText } }],
    });
    assert.ok(!sameTurn(call('{"command":"ls"}'), call('{"command":"pwd"}')));

    const transcript = [user('Привет'), assistant('Здравствуйте!')];
    appendWithOverlap(transcript, [user('Привет'), replayed('Здравствуйте!', 'r'), user('Как дела?')]);
    assert.deepEqual(transcript, [user('Привет'), assistant('Здравствуйте!'), user('Как дела?')]);
  });
});
