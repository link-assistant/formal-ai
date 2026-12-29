// G133: which seeded roles name the words of the path-first request.
import { installDefaultNodeSourceHost } from '../../js/server/default-node-source-bootstrap.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
await installDefaultNodeSourceHost(new WorkerHost());
const { bareSurfaces } = await import('../../js/agentic/write_request.mjs');
for (const role of process.argv.slice(2)) console.log(role, JSON.stringify(bareSurfaces(role).filter(s => /^[\x00-\x7f]*$/.test(s)).slice(0, 60)));
process.exit(0);
