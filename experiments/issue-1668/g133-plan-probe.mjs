// G133 probe: what the JS planner plans for a closed arithmetic module request.
// Usage: node experiments/issue-1668/g133-plan-probe.mjs '<request>'
import { installDefaultNodeSourceHost } from '../../js/server/default-node-source-bootstrap.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
const request = process.argv[2];
await installDefaultNodeSourceHost(new WorkerHost());
const { planChatStep } = await import('../../js/agentic/planner.mjs');
const { moduleFunctionRequest, closedArithmeticDeclaration } = await import('../../js/agentic/module_function.mjs');
const { ownedDeclaredCreateFrame } = await import('../../js/agentic/planner/owned_goals.mjs');
const messages = [{ role: 'system', content: '<env>\n  Working directory: /tmp/x\n</env>' }, { role: 'user', content: request }];
console.log('moduleFunctionRequest', JSON.stringify(moduleFunctionRequest(request)));
console.log('closedArithmeticDeclaration', closedArithmeticDeclaration(request));
console.log('ownedDeclaredCreateFrame', JSON.stringify(ownedDeclaredCreateFrame(request)));
const plan = await planChatStep(messages, ['read', 'write', 'edit', 'bash']);
console.log('plan', JSON.stringify(plan)?.slice(0, 800));
process.exit(0);
