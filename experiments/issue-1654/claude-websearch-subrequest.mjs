// Issue #1654: what does Claude Code send to the gateway when its WebSearch
// tool runs? The mock model asks for WebSearch on the first turn; every
// request body is written to OUT_DIR so the sub-request the tool itself makes
// (its server-side `web_search` tool and prompt) can be read from the client.
//
// Usage:
//   node experiments/issue-1654/claude-websearch-subrequest.mjs PORT OUT_DIR
//   ENABLE_TOOL_SEARCH=false ANTHROPIC_BASE_URL=http://127.0.0.1:PORT \
//     ANTHROPIC_AUTH_TOKEN=x claude -p "how to tie a tie" --model formal-ai \
//     --allowedTools WebSearch
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const port = Number(process.argv[2] || 18953);
const out = process.argv[3] || '/tmp/fa-exp/cc-websearch';
mkdirSync(out, { recursive: true });
let count = 0;

function sse(response, events) {
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const [event, data] of events) response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  response.end();
}

function message(content, stopReason) {
  const events = [['message_start', { type: 'message_start', message: {
    id: `msg_${count}`, type: 'message', role: 'assistant', model: 'formal-ai', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }]];
  content.forEach((block, index) => {
    if (block.type === 'tool_use') {
      events.push(['content_block_start', { type: 'content_block_start', index, content_block: { ...block, input: {} } }]);
      events.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } }]);
    } else {
      events.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }]);
      events.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }]);
    }
    events.push(['content_block_stop', { type: 'content_block_stop', index }]);
  });
  events.push(['message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } }]);
  events.push(['message_stop', { type: 'message_stop' }]);
  return events;
}

createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    count += 1;
    const raw = Buffer.concat(chunks).toString('utf8');
    const name = `${String(count).padStart(3, '0')}-${request.method}-${request.url.replace(/[^a-z0-9]+/giu, '_').slice(0, 50)}.json`;
    writeFileSync(path.join(out, name), raw || '{}');
    if (request.method !== 'POST') { response.writeHead(200); response.end('{}'); return; }
    const body = JSON.parse(raw || '{}');
    const tools = (body.tools ?? []).map((tool) => tool.type ?? tool.name);
    const serverSearch = tools.some((type) => String(type).startsWith('web_search_'));
    const sawToolResult = JSON.stringify(body.messages ?? []).includes('"tool_result"');
    let content;
    let stop = 'end_turn';
    if (serverSearch) content = [{ type: 'text', text: 'mock search answer: https://example.org/tie' }];
    else if (!sawToolResult && tools.includes('WebSearch')) {
      content = [{ type: 'tool_use', id: `toolu_${count}`, name: 'WebSearch', input: { query: 'how to tie a tie' } }];
      stop = 'tool_use';
    } else content = [{ type: 'text', text: 'done' }];
    if (body.stream) sse(response, message(content, stop));
    else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id: `msg_${count}`, type: 'message', role: 'assistant', model: 'formal-ai', content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } }));
    }
  });
}).listen(port, '127.0.0.1');
