// G133: which request variants the closed arithmetic declaration owns.
// Usage: node experiments/issue-1668/g133-frames.mjs
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
await installNodeHost(new WorkerHost());
const { closedArithmeticDeclaration } = await import('../../js/agentic/module_function.mjs');
const { planChatStep } = await import('../../js/agentic/planner.mjs');
const task = 'Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.';
for (const request of [task, task.replace('JavaScript ', ''), task.replace('a + b', 'a * b'), task.replace('Create', 'Write'),
  task + ' Deploy it.', 'Do not write. ' + task, task.replace('JavaScript', 'Python'), task.replace('file ', ''),
  task.replace('.', ' and run it.'), task.replace('a + b', 'a + c'), task.replace('exports', 'deletes'),
  task.replace('Create', 'I will create'), task.replace('sum.mjs', 'sum.mjs and other.mjs'), task + '"',
  task.replace('returning a + b', 'returning a + b quickly'), task.replace('JavaScript file', 'file JavaScript')]) {
  const plan = await planChatStep([{ role: 'user', content: request }], ['read', 'write', 'edit', 'bash']);
  console.log(closedArithmeticDeclaration(request), (plan?.calls ?? []).map(c => c.tool).join(',') || plan?.kind, '|', request);
}
process.exit(0);
