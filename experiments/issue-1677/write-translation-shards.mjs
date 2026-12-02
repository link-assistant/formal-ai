// Issue #1677: write the localized Telegram bot response shards.
//
// Input: the current English shard (data/seed/multilingual-responses-telegram-bot.lino)
// plus one translated shard per language in <dir>/<lang>.lino, whose intents may
// still use the earlier `_` spelling with abbreviations (telegram_setting_state_dir).
// Each translation is matched to the English record by its normalized intent, and
// must keep the English `{slot}` names and backtick code spans.
//
// Output: three shards with every intent's five languages side by side, as in the
// other response shards, each below the 1500-line Links Notation limit; the meaning
// of each intent is pointed at the shard that holds its wording.
// Usage: node experiments/issue-1677/write-translation-shards.mjs <dir>
import { readFileSync, writeFileSync } from 'node:fs';

const LANGUAGES = ['en', 'ru', 'hi', 'zh', 'es'];
const SHARDS = [
  {
    file: 'multilingual-responses-telegram-bot',
    first: 'telegram-bot-help',
    about: 'command replies (/help, /reset, /forget, /get, /set, /admin, /allow, /files, /run)',
  },
  {
    file: 'multilingual-responses-telegram-bot-notices',
    first: 'telegram-bot-guest-mode-off',
    about: 'runtime notices: Bot API and sandbox failures, settings problems, execution results, attachments, the agreement and Guest Mode',
  },
  {
    file: 'multilingual-responses-telegram-bot-settings',
    first: null, // the first telegram-setting-* intent
    about: 'descriptions of the documented settings keys (`telegram-setting-<key>` intents)',
  },
];
const EXPAND = { id: 'identifier', ids: 'identifiers', dir: 'directory', max: 'maximum' };
const normalize = (intent) =>
  intent.split(/[_-]/).map((word) => EXPAND[word] ?? word).join('-');
const slots = (text) => (text.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');
const ticks = (text) => (text.match(/`[^`]*`/g) ?? []).sort().join('|');

function records(path) {
  const out = [];
  for (const block of readFileSync(path, 'utf8').split(/^  response /m).slice(1)) {
    const intent = block.match(/^ {4}intent (\S+)$/m)[1];
    const text = block.match(/^ {4}text (".*")$/m)[1];
    out.push({ intent, text });
  }
  return out;
}

const dir = process.argv[2];
const english = records('data/seed/multilingual-responses-telegram-bot.lino');
if (english.length !== 134 && !process.argv.includes('--any-count')) {
  throw new Error(`expected the 134 English records, found ${english.length}`);
}
const translated = Object.fromEntries(
  LANGUAGES.slice(1).map((language) => [
    language,
    new Map(records(`${dir}/${language}.lino`).map(({ intent, text }) => [normalize(intent), text])),
  ]),
);
SHARDS[2].first = english.find(({ intent }) => intent.startsWith('telegram-setting-')).intent;
const starts = SHARDS.map(({ first }) => english.findIndex(({ intent }) => intent === first));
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
  for (const { intent, text: source } of english.slice(starts[index], starts[index + 1] ?? english.length)) {
    grounding.set(intent, shard.file);
    for (const language of LANGUAGES) {
      const text = language === 'en' ? source : translated[language].get(intent);
      if (text === undefined) throw new Error(`${language}/${intent}: no translation`);
      if (slots(text) !== slots(source)) throw new Error(`${language}/${intent}: slots differ`);
      if (ticks(text) !== ticks(source)) throw new Error(`${language}/${intent}: code spans differ`);
      out.push(`  response response-${intent}-${language}`, `    intent ${intent}`, `    language ${language}`, `    text ${text}`);
    }
  }
  writeFileSync(`data/seed/${shard.file}.lino`, `${out.join('\n')}\n`);
  console.log(`${shard.file}: ${out.length} lines`);
});

const meanings = 'data/seed/meanings-telegram-bot-intents.lino';
let current = null;
const lines = readFileSync(meanings, 'utf8').split('\n').map((line) => {
  const head = line.match(/^ {2}(\S+)$/);
  if (head) current = head[1];
  return grounding.has(current) && /^ {4}grounding "data\/seed\/multilingual-responses-telegram-bot/.test(line)
    ? `    grounding "data/seed/${grounding.get(current)}.lino"`
    : line;
});
writeFileSync(meanings, lines.join('\n'));
