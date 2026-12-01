// Issue #1668 P7: show the capability-routing triple for prompts (JS twin of
// rust/src/capability_routing.rs).
// Usage: node experiments/issue-1668/route-probe.mjs "prompt" ...
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
await installNodeHost(new WorkerHost());
const routing = await import('../../js/agentic/crate/capability_routing.mjs');
const prompts = process.argv.slice(2);
for (const prompt of prompts.length ? prompts : ['Как пользоваться OBS для записи видео с экрана компьютера?']) {
  console.log(prompt);
  console.log('  objects:', routing.objectType(prompt), 'acts:', routing.acts(prompt));
  console.log('  decision:', JSON.stringify(routing.routeDecision(prompt, ['Bash', 'Read', 'Grep'])));
  console.log('  no tools:', JSON.stringify(routing.routeDecision(prompt, [])));
}
process.exit(0);
