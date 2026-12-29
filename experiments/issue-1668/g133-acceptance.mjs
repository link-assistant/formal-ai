// G133: the acceptance verdicts for a JavaScript program saved as `.mjs`.
// Usage: node experiments/issue-1668/g133-acceptance.mjs [path]
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
await installNodeHost(new WorkerHost());
const { checkTask, specifyTask } = await import('../../js/agentic/task_acceptance.mjs');
const path = process.argv[2] ?? 'sum.mjs';
const task = `Create a JavaScript file ${path} that exports a function sum(a, b) returning a + b.`;
const specification = specifyTask(task);
const report = checkTask(specification, { task_identity: specification.task_identity,
  files: [{ path, source: 'export function sum(a, b) {\n  return a + b;\n}\n' }], program_path: path });
console.log(specification.language, JSON.stringify(report.verdicts), report.complete);
process.exit(0);
