// Issue #1654: a "what is X?" answer read from Wikipedia cites its source with
// the label of the dialog language and without the gap MediaWiki leaves where
// it drops a parenthetical ("кенгуру , —").
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { WorkerHost } from '../../../../js/server/worker-host.mjs';

const SUMMARIES = {
  ru: { title: 'Квокка', extract: 'Квокка, или Короткохвостый кенгуру , — единственный представитель рода Setonix семейства кенгуровых.' },
  en: { title: 'Quokka', extract: 'The quokka is a small macropod about the size of a domestic cat .' },
  zh: { title: '短尾矮袋鼠', extract: '短尾矮袋鼠是袋鼠科的一种小型有袋类动物 。' },
};
let host;
before(async () => {
  host = new WorkerHost();
  await host.run('0', {});
  host.context.fetch = async (url) => {
    const match = /^https:\/\/(\w+)\.wikipedia\.org\/api\/rest_v1\/page\/summary\//u.exec(String(url));
    const summary = match && SUMMARIES[match[1]];
    if (!summary) return new Response('{}', { status: 404 });
    const page = `https://${match[1]}.wikipedia.org/wiki/${encodeURIComponent(summary.title)}`;
    const body = { type: 'standard', lang: match[1], ...summary, content_urls: { desktop: { page } } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
});

for (const [prompt, label, gapless] of [
  ['Что такое квокка?', 'Источник', 'кенгуру, —'],
  ['What is a quokka?', 'Source', 'domestic cat.'],
  ['什么是短尾矮袋鼠？', '来源', '有袋类动物。'],
]) {
  test(`${prompt} cites Wikipedia as "${label}"`, async () => {
    const result = await host.solve(prompt);
    assert.equal(result.intent, 'wikipedia_lookup');
    assert.match(result.content, new RegExp(`\\n\\n${label}: \\[https://\\w+\\.wikipedia\\.org/wiki/`, 'u'));
    assert.ok(result.content.includes(gapless), result.content);
    assert.ok(!/\s[,.。]/u.test(result.content.split('\n\n')[0]), result.content);
  });
}
