import { installNodeHost } from '../js/agentic/node-host.mjs';
import { WorkerHost } from '../js/server/worker-host.mjs';
await installNodeHost(new WorkerHost());
const gp = await import('../js/agentic/general_planner.mjs');
const req = 'create the file /tmp/opencode/demo-note.txt containing one line of text';
// try each guard via reflection is hard; print general plan mode first
try { console.log('mode check:', JSON.stringify(gp.generalPlanMode?.(req) ?? 'n/a')); } catch {}
const keys = Object.keys(gp);
console.log(keys.filter(k => /plan|contract|owns|instruction/i.test(k)));
