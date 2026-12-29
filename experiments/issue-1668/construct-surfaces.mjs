// Prints the bare surfaces of the roles the "describes a code construct" check can use.
// Usage: node experiments/issue-1668/construct-surfaces.mjs <role> [role …]
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { bareSurfaces } from '../../js/agentic/write_request.mjs';
await installNodeHost(new WorkerHost());
for (const role of process.argv.slice(2)) console.log(role, JSON.stringify(bareSurfaces(role)));
