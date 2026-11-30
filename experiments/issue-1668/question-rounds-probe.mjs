// Probe: what the Codex report flow plans for the first and second question
// round of "Отправь отчёт об ошибке" (issue #1668, shot 07).
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
await installNodeHost(new WorkerHost());
const { chatCompletionFromPlan } = await import('../../js/server/agentic.mjs');
const { planChatStep } = await import('../../js/agentic/planner.mjs');
const tools = ['request_user_input', 'exec_command'];
const TOOLS = tools.map((name) => ({ type: 'function', function: { name, parameters: { type: 'object' } } }));
const messages = [{ role: 'user', content: 'Отправь отчёт об ошибке' }];
for (let round = 0; round < 3; round += 1) {
  const plan = await planChatStep(messages, tools);
  const chat = chatCompletionFromPlan({}, { tools: TOOLS, messages }, messages[0].content, plan, 0);
  const message = chat.choices[0].message;
  console.log(JSON.stringify({ round, content: message.content, calls: message.tool_calls.map((c) => c.function) }));
  if (!message.tool_calls.length || message.tool_calls[0].function.name !== 'request_user_input') break;
  const options = JSON.parse(message.tool_calls[0].function.arguments).questions[0].options;
  messages.push({ role: 'assistant', content: message.content, tool_calls: message.tool_calls });
  messages.push({ role: 'tool', tool_call_id: message.tool_calls[0].id, name: 'request_user_input', content: JSON.stringify({ answers: { [JSON.parse(message.tool_calls[0].function.arguments).questions[0].id]: { answers: [options[0].label] } } }) });
}
