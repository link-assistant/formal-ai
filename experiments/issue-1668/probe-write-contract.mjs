// Issue #1668: which write contract a request yields (target, content, payload span).
// Usage: node experiments/issue-1668/probe-write-contract.mjs "<request>"
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { parseWriteContract } from '../../js/agentic/general_planner.mjs';
import { ownedDeclaredCreateFrame } from '../../js/agentic/planner/owned_goals.mjs';

await installNodeHost(new WorkerHost());
const request = process.argv[2];
console.log('parseWriteContract:', JSON.stringify(parseWriteContract(request)));
console.log('ownedDeclaredCreateFrame:', JSON.stringify(ownedDeclaredCreateFrame(request)));
