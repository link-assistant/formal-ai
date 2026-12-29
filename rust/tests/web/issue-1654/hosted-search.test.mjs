// Issue #1654: Claude Code's WebSearch tool does not search by itself. It asks
// the gateway again with a server tool (`web_search_20250305`) and the prompt
// "Perform a web search for the query: <q>" (captured with
// experiments/issue-1654/claude-websearch-subrequest.mjs). The gateway handed
// that server tool back to the client as a `tool_use` it cannot run, searched
// for "query: <q>" when it did search, and on the Responses surface emitted an
// empty `web_search_call` with "Let me search the web for the web for …". The
// gateway now runs a hosted search itself and answers with the results.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { temporaryHome } from '../support/structured-log-fixture.mjs';
import { startServer } from '../../../../js/server/main.mjs';
import { WorkerHost } from '../../../../js/server/worker-host.mjs';

const ARTICLE = 'https://en.wikipedia.org/wiki/Open-source_license';
const ANSWERS = {
  'api.duckduckgo.com': {
    Heading: 'Open-source license',
    AbstractURL: ARTICLE,
    AbstractText: 'An open-source license is a type of license.',
    RelatedTopics: [{ FirstURL: 'https://duckduckgo.com/MIT_License', Text: 'MIT License - a permissive license' }],
  },
  'en.wikipedia.org': {
    pages: [{ key: 'Open-source_license', title: 'Open-source license', excerpt: 'type of license' }],
  },
};

async function hostedSearchServer(t) {
  const dir = temporaryHome(t);
  const requested = [];
  const networkFetch = async (url) => {
    const href = String(url);
    requested.push(href);
    const answer = ANSWERS[new URL(href).host];
    return answer
      ? new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })
      : new Response(null, { status: 404 });
  };
  const { server, url } = await startServer({
    agentMode: true,
    env: {
      FORMAL_AI_CACHE_DIR: dir, FORMAL_AI_MEMORY_PATH: path.join(dir, 'memory.lino'),
      FORMAL_AI_DREAMING: 'false', FORMAL_AI_RECORD_CHAT: '0', FORMAL_AI_ALLOW_NETWORK: 'true',
    },
    worker: new WorkerHost({ navigator: { onLine: true } }, { networkFetch }),
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { url, requested };
}

async function post(url, route, body) {
  const response = await fetch(`${url}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const text = await response.text();
  assert.ok(response.ok, text);
  return JSON.parse(text);
}

// The sub-request Claude Code's WebSearch tool sends (system prompt and client
// metadata omitted).
const claudeSearch = query => ({
  model: 'formal-ai', max_tokens: 128000, stream: false,
  tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }],
  tool_choice: { type: 'auto' },
  messages: [{ role: 'user', content: [{ type: 'text', text: `Perform a web search for the query: ${query}` }] }],
});

// The distinct queries sent to DuckDuckGo, past the provider probe (`ping`).
const searchedQueries = requested => [...new Set(requested
  .filter(href => new URL(href).host === 'api.duckduckgo.com')
  .map(href => new URL(href).searchParams.get('q'))
  .filter(query => query !== 'ping'))];

test('Claude Code WebSearch: the gateway runs the server tool and answers with the results', { timeout: 30_000 }, async (t) => {
  const { url, requested } = await hostedSearchServer(t);
  const reply = await post(url, '/v1/messages', claudeSearch('open source license'));
  assert.equal(reply.stop_reason, 'end_turn', JSON.stringify(reply));
  assert.ok(!reply.content.some(block => block.type === 'tool_use'), 'a server tool is never handed to the client');
  const text = reply.content.filter(block => block.type === 'text').map(block => block.text).join('\n');
  assert.ok(text.includes(ARTICLE), text);
  assert.deepEqual(searchedQueries(requested), ['open source license'], 'the instruction prefix is not searched for');
});

test('Claude Code WebSearch: a Russian query is searched as written', { timeout: 30_000 }, async (t) => {
  const { url, requested } = await hostedSearchServer(t);
  const reply = await post(url, '/v1/messages', claudeSearch('как какать'));
  assert.ok(!reply.content.some(block => block.type === 'tool_use'), JSON.stringify(reply));
  assert.deepEqual(searchedQueries(requested), ['как какать']);
});

test('Responses hosted web_search: the search is a completed web_search_call before its results', { timeout: 30_000 }, async (t) => {
  const { url, requested } = await hostedSearchServer(t);
  const request = {
    model: 'formal-ai', input: 'Search the web for open source license', stream: false, tools: [{ type: 'web_search' }],
  };
  const reply = await post(url, '/v1/responses', request);
  const kinds = reply.output.map(item => item.type);
  assert.deepEqual(kinds.filter(kind => kind !== 'reasoning'), ['web_search_call', 'message'], JSON.stringify(reply.output));
  const [call] = reply.output;
  assert.equal(call.status, 'completed');
  assert.deepEqual(call.action, { type: 'search', query: 'open source license', queries: ['open source license'] });
  const text = reply.output.find(item => item.type === 'message').content.map(part => part.text).join('\n');
  assert.ok(text.includes(ARTICLE), text);
  assert.doesNotMatch(text, /Let me search/u, 'the answer is the results, not a promise to search');
  assert.deepEqual(searchedQueries(requested), ['open source license']);

  const format = { type: 'json_schema', name: 'license', schema: {
    type: 'object', properties: { license: { type: 'string' } }, required: ['license'],
  } };
  const structured = await post(url, '/v1/responses', { ...request, text: { format } });
  assert.deepEqual(structured.output[0], call);
  assert.equal(structured.output.find(item => item.type === 'message').content[0].type, 'refusal');
  assert.deepEqual(structured.text.format, format);
  assert.deepEqual(structured.formal_ai, { status: 'refused', provenance: ['structured_derivation'] });
});
