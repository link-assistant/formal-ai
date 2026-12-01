// Issue #1668: replay a captured /api/anthropic/v1/messages request body
// (JSON file) against a fresh local server and print the response content.
// Usage: node experiments/issue-1668/replay-request.mjs body.json [--offline]
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../js/server/main.mjs';

const body = JSON.parse(readFileSync(process.argv[2], 'utf8'));
body.stream = false;
const home = mkdtempSync(path.join(os.tmpdir(), 'replay-'));
const env = { ...process.env, HOME: home, FORMAL_AI_HOME: home, ...(process.argv.includes('--offline') && { FORMAL_AI_NETWORK: '0' }) };
const run = await startServer({ agentMode: true, env });
const response = await fetch(`${run.url}/api/anthropic/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = await response.json();
console.log(JSON.stringify(json.content ?? json, null, 1).slice(0, 4000));
run.server.close();
process.exit(0);
