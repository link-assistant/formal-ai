// Prints normalizePrompt and the report-intent verdict for each argument (issue #1668).
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
const worker = new WorkerHost();
await installNodeHost(worker);
const { normalizePrompt } = await import('../../js/agentic/crate/engine.mjs');
const { isReportIntent } = await import('../../js/agentic/report_issue.mjs');
for (const prompt of process.argv.slice(2)) console.log(JSON.stringify(normalizePrompt(prompt)), isReportIntent(prompt));
