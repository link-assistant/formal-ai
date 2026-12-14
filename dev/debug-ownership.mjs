import { WorkerHost } from '../js/server/worker-host.mjs';
import { installNodeHost } from '../js/agentic/node-host.mjs';

await installNodeHost(new WorkerHost());

const gp = await import('../js/agentic/general_planner.mjs');
const og = await import('../js/agentic/planner/owned_goals.mjs');

const requests = [
  'create the file demo-note.txt containing hello world',
  'create file demo-note.txt containing one line of text',
  'create the file /tmp/opencode/demo-note.txt containing one line of text',
  'Write "hello" to demo-note.txt',
];

for (const request of requests) {
  console.log('---', JSON.stringify(request));
  try {
    const contract = gp.literalWriteOwnership(request);
    console.log('literalWriteOwnership:', contract ? JSON.stringify({ target: contract.target, content: contract.content }) : null);
    console.log('ownsCompleteLiteralRequest:', og.ownsCompleteLiteralRequest(request));
    const ledger = og.goalLedger(request);
    console.log('goalLedger:', ledger === null ? null : ledger.map(g => ({ kind: g.kind, target: g.target })));
  } catch (error) {
    console.log('error:', error.message);
  }
}