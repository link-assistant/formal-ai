// Issue #1677: turn <lang>.tsv files (intent<TAB>"text", same order as the
// English shard) into data/seed/multilingual-responses-telegram-bot-<lang>.lino.
// Usage: node experiments/issue-1677/write-translation-shards.mjs <tsv-dir> ru hi zh es
import { readFileSync, writeFileSync } from 'node:fs';

const NAMES = { ru: 'Russian', hi: 'Hindi', zh: 'Chinese', es: 'Spanish' };
const [dir, ...languages] = process.argv.slice(2);
const slots = (text) => (text.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');
const ticks = (text) => (text.match(/`[^`]*`/g) ?? []).sort().join('|');
const english = new Map(
  readFileSync(`${dir}/en.tsv`, 'utf8').trimEnd().split('\n').map((line) => line.split('\t')),
);
for (const language of languages) {
  const rows = readFileSync(`${dir}/${language}.tsv`, 'utf8').trimEnd().split('\n').map((line) => line.split('\t'));
  if (rows.length !== english.size) throw new Error(`${language}: ${rows.length} rows`);
  const out = [
    `# ${NAMES[language]} wording of the Docker-first Telegram bot (issue #1677), one`,
    '# row per intent of multilingual-responses-telegram-bot. The bot picks the',
    '# language of the message, falling back to the Telegram client language.',
    'multilingual_responses',
  ];
  for (const [intent, text] of rows) {
    const source = english.get(intent);
    if (source === undefined) throw new Error(`${language}: unknown intent ${intent}`);
    if (!/^".*"$/.test(text)) throw new Error(`${language}/${intent}: not quoted`);
    if (slots(text) !== slots(source)) throw new Error(`${language}/${intent}: slots differ`);
    if (ticks(text) !== ticks(source)) throw new Error(`${language}/${intent}: code spans differ`);
    out.push(`  response response-${intent.replaceAll("_", "-")}-${language}`, `    intent ${intent}`, `    language ${language}`, `    text ${text}`);
  }
  writeFileSync(`data/seed/multilingual-responses-telegram-bot-${language}.lino`, `${out.join('\n')}\n`);
  console.log(`${language}: ${rows.length} responses`);
}
