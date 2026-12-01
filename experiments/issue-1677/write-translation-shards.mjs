// Issue #1677: write the Telegram bot response shards from <dir>/<lang>.tsv
// (intent<TAB>"text", one row per intent, same order in every language).
// Each intent's five languages sit together, as in the other response shards,
// and response ids spell abbreviations in full (data/meta/notation-rules.lino),
// so the notation ratchet sees no new abbreviated or repeated names.
// Usage: node experiments/issue-1677/write-translation-shards.mjs /tmp/recover1677
import { readFileSync, writeFileSync } from 'node:fs';

const LANGUAGES = ['en', 'ru', 'hi', 'zh', 'es'];
const SHARDS = [
  {
    file: 'multilingual-responses-telegram-bot',
    first: 'telegram_bot_help',
    about: 'command replies (/help, /reset, /forget, /get, /set, /admin, /allow, /files, /run)',
  },
  {
    file: 'multilingual-responses-telegram-bot-notices',
    first: 'telegram_bot_guest_mode_off',
    about: 'runtime notices: Bot API and sandbox failures, settings problems, execution results, attachments, the agreement and Guest Mode',
  },
  {
    file: 'multilingual-responses-telegram-bot-settings',
    first: 'telegram_setting_state_dir',
    about: 'descriptions of the documented settings keys (`telegram_setting_<key>`, dots as underscores)',
  },
];
const dir = process.argv[2];
const slots = (text) => (text.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');
const ticks = (text) => (text.match(/`[^`]*`/g) ?? []).sort().join('|');
const rules = readFileSync('data/meta/notation-rules.lino', 'utf8');
const expansions = new Map(
  [...rules.matchAll(/^ {4}([a-z]+) ([a-z]+)$/gm)].map(([, short, full]) => [short, full]),
);
const responseId = (intent, language) =>
  ['response', ...intent.split('_').map((word) => expansions.get(word) ?? word), language].join('-');
const rows = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    readFileSync(`${dir}/${language}.tsv`, 'utf8').trimEnd().split('\n').map((line) => line.split('\t')),
  ]),
);
const intents = rows.en.map(([intent]) => intent);
const starts = SHARDS.map(({ first }) => intents.indexOf(first));
if (starts.some((start) => start < 0)) throw new Error('a shard start intent is missing');
const grounding = new Map();
SHARDS.forEach((shard, index) => {
  const out = [
    `# The Docker-first Telegram bot (issue #1677): ${shard.about}.`,
    '# The bot renders these through `telegram_bot::say` and `KeySpec::description`',
    '# in the language of the message (falling back to the Telegram client',
    '# language, then English) instead of typing prose into Rust (R379). `{slot}`',
    '# names are filled in one pass.',
    'multilingual_responses',
  ];
  for (let row = starts[index]; row < (starts[index + 1] ?? intents.length); row += 1) {
    const intent = intents[row];
    grounding.set(intent, shard.file);
    for (const language of LANGUAGES) {
      const [name, text] = rows[language][row];
      if (name !== intent) throw new Error(`${language} row ${row}: ${name} is not ${intent}`);
      if (!/^".*"$/.test(text)) throw new Error(`${language}/${intent}: not quoted`);
      if (slots(text) !== slots(rows.en[row][1])) throw new Error(`${language}/${intent}: slots differ`);
      if (ticks(text) !== ticks(rows.en[row][1])) throw new Error(`${language}/${intent}: code spans differ`);
      out.push(`  response ${responseId(intent, language)}`, `    intent ${intent}`, `    language ${language}`, `    text ${text}`);
    }
  }
  writeFileSync(`data/seed/${shard.file}.lino`, `${out.join('\n')}\n`);
  console.log(`${shard.file}: ${out.length} lines`);
});
// Point each intent's meaning at the shard that now holds its wording.
const meanings = 'data/seed/meanings-telegram-bot-intents.lino';
let current = null;
const lines = readFileSync(meanings, 'utf8').split('\n').map((line) => {
  const head = line.match(/^ {2}([a-z_]+)$/);
  if (head) current = head[1];
  return grounding.has(current) && /^ {4}grounding "data\/seed\/multilingual-responses-telegram-bot/.test(line)
    ? `    grounding "data/seed/${grounding.get(current)}.lino"`
    : line;
});
writeFileSync(meanings, lines.join('\n'));
