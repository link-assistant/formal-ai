// Issue #1677: the JavaScript webhook mirrors rust/src/telegram.rs reply
// gating. Public chats are answered only for a mention, a reply to the bot
// or a command; the chat title no longer matters; a leading `@bot` mention is
// stripped before solving.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { handleTelegramWebhook } from '../../../js/server/telegram.mjs';
import { startServer } from '../../../js/server/main.mjs';

const group = (extra) => ({
  message: { message_id: 1, chat: { id: -1001, type: 'supergroup', title: 'formal-ai' }, from: { id: 5 }, ...extra },
});

async function webhook(update) {
  // Ignored updates return before the context is touched.
  return handleTelegramWebhook(null, { body: JSON.stringify(update) });
}

test('public chats without a mention, reply or command are ignored, whatever the title', async () => {
  for (const update of [
    group({ text: 'Write me hello world program in Rust' }),
    group({ text: '@someone_else hi', entities: [{ type: 'mention', offset: 0, length: 13 }] }),
    group({ text: 'more', reply_to_message: { message_id: 2, chat: { id: -1001, type: 'supergroup' }, from: { id: 6, is_bot: false } } }),
    { channel_post: { message_id: 3, chat: { id: -1002, type: 'channel', title: 'formal-ai news' }, text: 'formal-ai release' } },
  ]) {
    const previous = process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME;
    process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME = 'formal_ai_bot';
    try {
      const response = await webhook(update);
      assert.equal(response.statusCode, 200);
      assert.equal(response.body, '', JSON.stringify(update));
    } finally {
      if (previous === undefined) delete process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME;
      else process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME = previous;
    }
  }
});

test('mentions, replies and commands are answered and the mention is stripped', { timeout: 60_000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'formal-ai-1677-'));
  const env = {
    ...process.env, FORMAL_AI_SOURCE_USAGE_RUST_GRAMMAR: 'false', FORMAL_AI_SILENT: '1',
    FORMAL_AI_LOG_DIR: directory, FORMAL_AI_MEMORY_PATH: path.join(directory, 'memory.lino'),
  };
  const { server, url } = await startServer({ env, port: 0 });
  try {
    const post = async (update) => {
      const response = await fetch(`${url}/telegram/webhook`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(update),
      });
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.notEqual(body, '', JSON.stringify(update));
      return JSON.parse(body);
    };
    const mention = await post(group({ text: '@formal_ai_bot Hello', entities: [{ type: 'mention', offset: 0, length: 14 }] }));
    assert.match(mention.text, /Hi[!,]/u);
    assert.equal(mention.chat_id, -1001);
    const reply = await post(group({
      text: 'Hello', reply_to_message: { message_id: 2, chat: { id: -1001, type: 'supergroup' }, from: { id: 999, is_bot: true } },
    }));
    assert.match(reply.text, /Hi[!,]/u);
    const command = await post(group({ text: '/version', entities: [{ type: 'bot_command', offset: 0, length: 8 }] }));
    assert.match(command.text, /^formal-ai \d/u);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
