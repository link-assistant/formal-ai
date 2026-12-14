import { planChatStepResolved } from '../js/agentic/planner.mjs';

const task = process.argv[2] ?? 'Create the file /tmp/opencode/demo-note.txt containing one line of text.';
const toolNames = ['workspace_write', 'run_shell', 'read_file', 'edit_file', 'apply_patch', 'workspace_create'];
const plan = await planChatStepResolved([{ role: 'user', content: task }], toolNames);
console.log(JSON.stringify(plan));