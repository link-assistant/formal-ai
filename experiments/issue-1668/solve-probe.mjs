// Issue #1668: run one prompt through the server's WorkerHost solver and print
// intent, evidence links and the answer head.
// Usage: node experiments/issue-1668/solve-probe.mjs "prompt"
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { createReadOnlyFetch } from '../../js/server/read-access.mjs';

const prompt = process.argv[2] ?? 'Как пользоваться OBS для записи видео с экрана компьютера?';
const host = new WorkerHost({ navigator: { onLine: true } }, { networkFetch: createReadOnlyFetch() });
const answer = await host.solve(prompt, []);
console.log('intent:', answer.intent);
console.log('evidence:', (answer.evidence ?? []).slice(0, 40));
console.log('diagnostics:', JSON.stringify(answer.diagnostics ?? null).slice(0, 1500));
console.log(String(answer.content).slice(0, 1500));
process.exit(0);
