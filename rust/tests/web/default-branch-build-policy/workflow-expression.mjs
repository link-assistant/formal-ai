import {Script} from 'node:vm';

export function evaluate(expression, event, ref, variables = {}, {
  results = {}, outputs: changed = {}, releaseMode = 'checks', publishedSourceSha = '', headSha, isCancelled = false,
  defaultResult = 'success',
} = {}) {
  if (typeof expression !== 'string') return expression;
  const source = expression.trim().replace(/^\$\{\{\s*|\s*\}\}$/gu, '')
    .replace(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/gu, (_, key) => '[' + JSON.stringify(key) + ']');
  const outputs = new Proxy(changed, { get: (target, key) => target[key] ?? 'true' });
  const needs = new Proxy(results, { get: (target, key) => ({ result: target[key] ?? defaultResult, outputs }) });
  return new Script(source).runInNewContext({
    github: {
      event_name: event,
      ref,
      sha: headSha,
      event: { inputs: { release_mode: releaseMode }, workflow_run: { head_branch: 'main' } },
    },
    vars: { FORMAL_AI_FULL_PR_CI: 'run', FORMAL_AI_FULL_INTEGRATION: 'run', ...variables },
    needs,
    inputs: { 'published-source-sha': publishedSourceSha },
    cancelled: () => isCancelled,
    always: () => true,
    fromJSON: JSON.parse,
    startsWith: (value, prefix) => value.toLowerCase().startsWith(prefix.toLowerCase()),
  }, { timeout: 100 });
}
