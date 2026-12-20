import { WorkerHost } from '../js/server/worker-host.mjs';
import { installNodeHost } from '../js/agentic/node-host.mjs';

await installNodeHost(new WorkerHost());

const gp = await import('../js/agentic/general_planner.mjs');

const requests = [
  'create the file demo-note.txt containing hello world',
  'create the file /tmp/opencode/demo-note.txt containing one line of text',
  'create the file /tmp/dogfood-sandbox4/demo-note.txt containing one line of text',
];

for (const request of requests) {
  console.log('---', JSON.stringify(request));
  const plan = gp.composeGeneralChangePlan(request);
  console.log('plan mode:', plan?.mode ?? null, plan ? Object.keys(plan) : '');
}