// Issue #1654: record the exact request bodies an agentic CLI sends to a
// model endpoint, so the tool schemas (Codex shell escalation fields, Codex
// request_user_input, Claude Code deferred tools) are read from the clients
// themselves rather than guessed. Every body is written to OUT_DIR and the
// server answers 500 so the client stops after its first request.
//
// Usage: node experiments/issue-1654/capture-client-requests.mjs PORT OUT_DIR
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const port = Number(process.argv[2] || 18940);
const out = process.argv[3] || '/tmp/fa-exp/captures';
mkdirSync(out, { recursive: true });
let count = 0;
createServer((request, response) => {
  const chunks = [];
  request.on('data', chunk => chunks.push(chunk));
  request.on('end', () => {
    count += 1;
    const body = Buffer.concat(chunks).toString('utf8');
    const name = `${String(count).padStart(3, '0')}-${request.method}-${request.url.replace(/[^a-z0-9]+/giu, '_').slice(0, 60)}.json`;
    writeFileSync(path.join(out, name), body || '{}');
    if (request.url.includes('/models')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'formal-ai', object: 'model' }] }));
      return;
    }
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'capture only', type: 'server_error' } }));
  });
}).listen(port, '127.0.0.1', () => console.log(`capturing on ${port} into ${out}`));
