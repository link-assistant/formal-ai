// Issue #1668 P7: replay the OBS how-to over /api/anthropic/v1/messages with
// Claude Code's tool list (no WebSearch/WebFetch) and print the answer.
// Usage: node experiments/issue-1668/open-broadcaster-server-probe.mjs ["prompt"] [--offline]
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../js/server/main.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
import { createReadOnlyFetch, readNetworkAllowed } from '../../js/server/read-access.mjs';

const prompt = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'Как пользоваться OBS для записи видео с экрана компьютера?';
const home = mkdtempSync(path.join(os.tmpdir(), 'obs-probe-'));
const env = { ...process.env, HOME: home, FORMAL_AI_HOME: home, FORMAL_AI_NETWORK: process.argv.includes('--offline') ? '0' : process.env.FORMAL_AI_NETWORK };
const HISTORY = [
  { role: 'user', content: 'Привет' },
  { role: 'assistant', content: 'Здравствуйте! Чем могу помочь?' },
  { role: 'user', content: 'Как какать?' },
  { role: 'assistant', content: '## Как какать\n\n1. Прислушивайтесь к своему организму.\n2. Расслабьтесь.' },
  { role: 'user', content: 'Как разгладить мятую бумагу?' },
  { role: 'assistant', content: '## Как разгладить мятую бумагу\n\n1. Слегка увлажните бумагу дистиллированной водой.' },
];
// --trace wraps the serving worker to print every solve's prompt, options and verdict.
let worker;
if (process.argv.includes('--trace')) {
  worker = new WorkerHost({ navigator: { onLine: readNetworkAllowed(env) } }, { networkFetch: createReadOnlyFetch({ env }) });
  const solve = worker.solve.bind(worker);
  worker.solve = async (text, history, options) => {
    const result = await solve(text, history, options);
    console.error('[solve]', JSON.stringify({ text: String(text).slice(0, 120), turns: history?.length, options, intent: result?.intent, evidence: (result?.evidence ?? []).filter((link) => !link.startsWith('how_to:')), content: String(result?.content ?? '').slice(0, 300) }));
    return result;
  };
}
const run = await startServer({ agentMode: true, env, ...(worker && { worker }) });
const tools = ['Agent', 'AskUserQuestion', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'ToolSearch', 'Write']
  .map(name => ({ name, description: name, input_schema: { type: 'object', properties: {} } }));
const body = { model: 'formal-ai', max_tokens: 4096, system: 'You are Claude Code.', tools, messages: [...(process.argv.includes('--history') ? HISTORY : []), { role: 'user', content: prompt }] };
const response = await fetch(`${run.url}/api/anthropic/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = await response.json();
console.log(JSON.stringify(json.content, null, 1).slice(0, 3000));
run.server.close();
process.exit(0);
