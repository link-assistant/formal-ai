// Issue #1668: the OBS how-to went to `list_dir` under Claude Code's tool set.
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { parseChatMessage } from '../../js/server/chat-request.mjs';
import { planChatStep } from '../../js/agentic/planner.mjs';
await installNodeHost(new WorkerHost());
const TOOLS = {
  claude: ['Agent', 'AskUserQuestion', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'ToolSearch', 'Write'],
  claudeWeb: ['Agent', 'AskUserQuestion', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch', 'Write'],
  codex: ['shell', 'apply_patch', 'update_plan', 'request_user_input', 'view_image'],
  opencode: ['bash', 'read', 'glob', 'grep', 'webfetch', 'websearch', 'question', 'todowrite'],
};
const prompt = process.argv[2] || 'Как пользоваться OBS для записи видео с экрана компьютера?';
for (const [name, tools] of Object.entries(TOOLS)) {
  const plan = await planChatStep([parseChatMessage({ role: 'user', content: prompt })], tools);
  console.log(name, '=>', plan?.kind, (plan?.calls || []).map((c) => `${c.tool} ${String(c.arguments).slice(0, 160)}`).join(' | '), String(plan?.answer || '').slice(0, 200));
}
