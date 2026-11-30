// Issue #1654: post a hosted web search (Anthropic server tool or Responses
// `web_search`) to a JS server whose network is scripted, and print the reply
// and every URL the search asked for.
// TRACE_SOLVES=1 prints where each worker solve came from.
// Usage: node experiments/issue-1654/hosted-search-roundtrip.mjs [messages|responses] [query]
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../../js/server/main.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';

const [surface = 'responses', query = 'open source license'] = process.argv.slice(2);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fa-hosted-'));
const requested = [];
const networkFetch = async (url) => {
  requested.push(String(url));
  if (new URL(String(url)).host === 'api.duckduckgo.com') {
    return new Response(JSON.stringify({ Heading: 'X', AbstractURL: 'https://en.wikipedia.org/wiki/X', AbstractText: 'X is X.' }),
      { headers: { 'content-type': 'application/json' } });
  }
  return new Response(null, { status: 404 });
};
const worker = new WorkerHost({ navigator: { onLine: true } }, { networkFetch });
if (process.env.TRACE_SOLVES) { const solve = worker.solve.bind(worker); worker.solve = (...args) => { console.error('SOLVE', JSON.stringify(args[0]).slice(0, 80), new Error().stack.split('\n').slice(2, 9).join(' <- ')); return solve(...args); }; }
const { server, url } = await startServer({
  agentMode: true,
  env: { FORMAL_AI_CACHE_DIR: dir, FORMAL_AI_MEMORY_PATH: path.join(dir, 'memory.lino'), FORMAL_AI_DREAMING: 'false', FORMAL_AI_RECORD_CHAT: '0', FORMAL_AI_ALLOW_NETWORK: 'true' },
  worker,
});
const body = surface === 'messages'
  ? { model: 'formal-ai', max_tokens: 1000, stream: false, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }],
    messages: [{ role: 'user', content: [{ type: 'text', text: `Perform a web search for the query: ${query}` }] }] }
  : { model: 'formal-ai', input: `Search the web for ${query}`, stream: false, tools: [{ type: 'web_search' }] };
const response = await fetch(`${url}/v1/${surface}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const reply = await response.json();
console.log(JSON.stringify({ ...reply, thinking_steps: undefined, output: reply.output?.map(item => ({ ...item, thinking_steps: undefined })) }, null, 1));
console.log('requested:', requested);
server.close();
fs.rmSync(dir, { recursive: true, force: true });
