// Issue #1654: which query does the worker extract from the prompt Claude
// Code's WebSearch tool sends its gateway ("Perform a web search for the
// query: …"), and from Codex-style explicit search prompts?
// Usage: node experiments/issue-1654/hosted-search-query.mjs
import vm from 'node:vm';
import { WorkerHost } from '../../js/server/worker-host.mjs';

const host = new WorkerHost();
await host.boot();
for (const prompt of [
  'Perform a web search for the query: как какать',
  'Perform a web search for the query: how to tie a tie',
  'Search the web for pancakes',
  'найди в интернете как какать',
]) {
  const request = vm.runInContext(
    `extractWebSearchRequest(${JSON.stringify(prompt)}, normalizePrompt(${JSON.stringify(prompt)}))`,
    host.context,
  );
  console.log(JSON.stringify(prompt), '->', JSON.stringify(request));
}
