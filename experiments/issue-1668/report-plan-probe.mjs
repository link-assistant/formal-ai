// Show the full agentic plan for report / non-report prompts (issue #1668).
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { parseChatMessage } from '../../js/server/chat-request.mjs';
import { planChatStep } from '../../js/agentic/planner.mjs';
await installNodeHost(new WorkerHost());
const prompts = process.argv.slice(2);
for (const prompt of prompts) {
  const plan = await planChatStep([parseChatMessage({ role: 'user', content: prompt })], ['request_user_input', 'bash']);
  console.log(prompt, '=>', plan?.kind, (plan?.calls || []).map((c) => c.tool).join(','), (plan?.answer || '').slice(0, 80));
}
