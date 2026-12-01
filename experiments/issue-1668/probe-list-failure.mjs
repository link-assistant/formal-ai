#!/usr/bin/env node
// Issue #1668: replay a `list` result to the JS planner and print the final
// plan with its disposition, to trace why a successful listing was answered
// as "The command failed: …".
// Usage: node experiments/issue-1668/probe-list-failure.mjs "<prompt>" "<listing>"
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';

await installNodeHost(new WorkerHost());
const planner = await import('../../js/agentic/planner.mjs');
const [prompt, listing = 'a.rs\nb.rs'] = process.argv.slice(2);
const tools = ['bash', 'edit', 'grep', 'list', 'read', 'write'];
const messages = [{ role: 'user', content: prompt }];
const first = await planner.planChatStep(messages, tools);
console.log('first:', JSON.stringify(first));
const call = first.calls[0];
messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: call.tool, arguments: call.arguments } }] });
messages.push({ role: 'tool', tool_call_id: 'c1', name: call.tool, content: listing });
console.log('second:', JSON.stringify(await planner.planChatStepResolved(messages, tools)));
