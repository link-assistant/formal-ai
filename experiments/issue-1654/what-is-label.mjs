// Issue #1654: the worker's Wikipedia answer cites its source in the dialog language.
// Usage: node experiments/issue-1654/what-is-label.mjs ["Что такое квокка?"]
import { WorkerHost } from '../../js/server/worker-host.mjs';

const prompt = process.argv[2] ?? 'Что такое квокка?';
const SUMMARY = {
  type: 'standard', title: 'Квокка', lang: 'ru',
  extract: 'Квокка, или Короткохвостый кенгуру , — единственный представитель рода Setonix семейства кенгуровых.',
  content_urls: { desktop: { page: 'https://ru.wikipedia.org/wiki/%D0%9A%D0%B2%D0%BE%D0%BA%D0%BA%D0%B0' } },
};
const host = new WorkerHost();
await host.run("0", {});
const requested = [];
host.context.fetch = async (url) => {
  requested.push(String(url));
  const ok = /wikipedia\.org\/api\/rest_v1\/page\/summary\//u.test(String(url));
  return new Response(ok ? JSON.stringify(SUMMARY) : '{}', { status: ok ? 200 : 404, headers: { 'content-type': 'application/json' } });
};
const result = await host.solve(prompt);
console.log(result.intent, JSON.stringify(result.content ?? result.answer));
console.log(requested.slice(0, 8).join('\n'));
