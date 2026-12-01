// G133 flow: steps the JS planner through the create-module task with
// simulated tool results and prints each plan.
// Usage: node experiments/issue-1668/g133-flow.mjs ['<request>']
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
await installNodeHost(new WorkerHost());
const { planChatStep } = await import('../../js/agentic/planner.mjs');
const request = process.argv[2] ?? 'Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.';
const tools = ['read', 'write', 'edit', 'bash'];
const messages = [{ role: 'user', content: request }];
const results = { read: 'Error: File not found: sum.mjs', write: 'Wrote file successfully.', bash: '' };
for (let step = 0; step < 6; step += 1) {
  const plan = await planChatStep(messages, tools);
  console.log(step, JSON.stringify(plan).slice(0, 1500));
  if (plan?.kind !== 'tool_calls') break;
  const call = plan.calls[0];
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + step, type: 'function', function: { name: call.tool, arguments: call.arguments } }] });
  messages.push({ role: 'tool', tool_call_id: 'c' + step, name: call.tool, content: results[call.tool] ?? '' });
}
process.exit(0);
