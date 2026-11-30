// Issue #1654: play the client rounds an agentic CLI drives for "Как какать?"
// when the solver's own lookup is unverified (offline), and print each plan.
// Usage: FORMAL_AI_OFFLINE=1 node experiments/issue-1654/how-to-rounds.mjs [claude|opencode|codex]
import { createChatCompletion } from '../../js/server/openai.mjs';
import { parseChatRequest } from '../../js/server/chat-request.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';

const client = process.argv[2] ?? 'claude';
const prompt = process.argv[3] ?? 'Как какать?';
const fn = (name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } });
const TOOLS = {
  claude: ['Agent', 'Bash', 'Edit', 'Read', 'ToolSearch', 'Write', 'AskUserQuestion'],
  opencode: ['bash', 'read', 'write', 'edit', 'websearch', 'webfetch', 'question'],
  codex: ['exec_command', 'request_user_input', 'web_search'],
};
const SEARCH_RESULT = [
  'Links: [{"title":"Как хорошо покакать: 13 шагов","url":"https://ru.wikihow.com/хорошо-покакать"}',
  ' {"title":"Как правильно какать","url":"https://example.com/kak-kakat"}]',
  'https://example.com/kak-kakat https://ru.wikihow.com/хорошо-покакать',
].join('\n');
const PAGE = 'Как хорошо покакать. 1. Прислушивайтесь к своему организму и не откладывайте поход в туалет. 2. Расслабьтесь, сидя на унитазе, и ровно дышайте. 3. Пейте достаточно воды и ешьте клетчатку, чтобы какать было легче.';
const ctx = { worker: new WorkerHost(), agentMode: true };
const messages = [{ role: 'user', content: prompt }];
// Codex advertises its web search as a hosted (server-side) tool, not a function.
let tools = TOOLS[client].map(name => (client === 'codex' && name === 'web_search') ? { type: 'web_search' } : fn(name));
for (let round = 0; round < 6; round += 1) {
  const request = parseChatRequest(JSON.stringify({ messages, tools }));
  const completion = await createChatCompletion(ctx, request);
  const message = completion.choices[0].message;
  const calls = message.tool_calls ?? [];
  console.log(`round ${round}:`, calls.length ? calls.map(c => `${c.function.name} ${c.function.arguments}`).join(' | ') : `FINAL ${JSON.stringify(message.content)}`);
  if (!calls.length) break;
  messages.push({ role: 'assistant', content: '', tool_calls: calls });
  for (const call of calls) {
    const name = call.function.name;
    let content = 'ok';
    if (name === 'ToolSearch') { content = 'Loaded tools: WebSearch, WebFetch'; tools = [...tools, fn('WebSearch'), fn('WebFetch')]; }
    else if (/search/iu.test(name)) content = SEARCH_RESULT;
    else if (/fetch/iu.test(name)) content = PAGE;
    messages.push({ role: 'tool', tool_call_id: call.id, name, content });
  }
}
process.exit(0);
