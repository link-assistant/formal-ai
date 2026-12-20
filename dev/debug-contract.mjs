import { WorkerHost } from '../js/server/worker-host.mjs';
import { installNodeHost } from '../js/agentic/node-host.mjs';

await installNodeHost(new WorkerHost());

const gp = await import('../js/agentic/general_planner.mjs');

const requests = [
  'create the file demo-note.txt containing hello world',
  'create the file /tmp/opencode/demo-note.txt containing hello world',
  'create the file demo-note.txt containing one line of text',
  'create the file /tmp/opencode/demo-note.txt containing one line of text',
  'Write "hello" to demo-note.txt',
  'Write "hello" to /tmp/opencode/demo-note.txt',
  'create the file demo-note.txt with the text "hello"',
  'create the file /tmp/opencode/demo-note.txt with the text "hello"',
];

for (const request of requests) {
  const contract = gp.parseWriteContract(request);
  console.log(request, '=>', contract ? JSON.stringify({ target: contract.target, content: contract.content }) : null);
}