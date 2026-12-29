// Probe: does the JS webhook gate group messages and strip a leading mention?
import { handleTelegramWebhook } from '../js/server/telegram.mjs';
const group = (text, entities = []) => JSON.stringify({ update_id: 1, message: {
  message_id: 1, chat: { id: -1, type: 'supergroup', title: 'formal-ai fans' },
  from: { id: 5, is_bot: false }, text, entities } });
for (const [label, body] of [
  ['unaddressed', group('What is 2 + 2?')],
  ['mention', group('@formal_ai_bot What is 2 + 2?', [{ type: 'mention', offset: 0, length: 14 }])],
]) {
  const response = await handleTelegramWebhook({}, { body });
  console.log(label, response.status, String(response.body).slice(0, 300));
}
