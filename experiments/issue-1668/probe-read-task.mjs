#!/usr/bin/env node
// Issue #1668: print the file-read task the JS planner derives for each prompt.
// Usage: node experiments/issue-1668/probe-read-task.mjs "<prompt>" ...
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';

await installNodeHost(new WorkerHost());
const { fileReadTaskFor, ownedReadPaths } = await import('../../js/agentic/file_read.mjs');
for (const prompt of process.argv.slice(2)) {
  console.log(JSON.stringify(prompt), '->', JSON.stringify(fileReadTaskFor(prompt)),
    'owned:', JSON.stringify(ownedReadPaths(prompt, 'file_read_action_cue')));
}
