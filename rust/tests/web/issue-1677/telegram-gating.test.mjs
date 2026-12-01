// Issue #1677: the JS webhook mirrors the Rust reply gating. Public chats are
// answered only when addressed (mention, reply to a bot, own command); the
// chat-title heuristic is gone; a leading mention is stripped before solving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleTelegramWebhook } from '../../../../js/server/telegram.mjs';

const group = (text, entities = [], extra = {}) => ({ body: JSON.stringify({ update_id: 1, message: {
  message_id: 1, chat: { id: -100, type: 'supergroup', title: 'formal-ai fans' },
  from: { id: 5, is_bot: false }, text, entities, ...extra } }) });
const mention = (name) => [{ type: 'mention', offset: 0, length: name.length + 1 }];
const silent = (response) => response.statusCode === 200 && String(response.body) === '';

test('unaddressed group messages stay silent even when the title matches', { timeout: 30_000 }, async () => {
  assert.ok(silent(await handleTelegramWebhook({}, group('formal-ai what is 2 + 2?'))));
  const replyToHuman = group('and 3 + 3?', [], { reply_to_message: {
    message_id: 2, chat: { id: -100, type: 'supergroup' }, from: { id: 6, is_bot: false } } });
  assert.ok(silent(await handleTelegramWebhook({}, replyToHuman)));
});

test('a leading mention addresses the bot and is stripped before solving', { timeout: 30_000 }, async () => {
  const response = await handleTelegramWebhook({}, group('@formal_ai_bot /version', mention('formal_ai_bot')));
  assert.equal(response.statusCode, 200);
  const reply = JSON.parse(String(response.body));
  assert.equal(reply.method, 'sendMessage');
  assert.match(reply.text, /^formal-ai \d/);
});

test('FORMAL_AI_TELEGRAM_BOT_USERNAME narrows mentions and commands to this bot', { timeout: 30_000 }, async () => {
  const previous = process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME;
  process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME = 'formal_ai_bot';
  try {
    assert.ok(silent(await handleTelegramWebhook({}, group('@other_bot /version', mention('other_bot')))));
    const other = group('/version@other_bot', [{ type: 'bot_command', offset: 0, length: 18 }]);
    assert.ok(silent(await handleTelegramWebhook({}, other)));
    const own = group('/version@formal_ai_bot', [{ type: 'bot_command', offset: 0, length: 22 }]);
    assert.match(JSON.parse(String((await handleTelegramWebhook({}, own)).body)).text, /^formal-ai /);
  } finally {
    if (previous === undefined) delete process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME;
    else process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME = previous;
  }
});
