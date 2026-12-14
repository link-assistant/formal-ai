// PR #1188 TEACH-F: the open gaps of experiments/formal_ai_subagent/gaps.md
// taught to Formal AI (ledger rows T210-T229, T290-T299 and T360-T369 in
// docs/case-studies/pull-request-1188/formal-ai-dogfood.md). Each request is
// replayed through the planner the JS server runs (`planChatStep`) over an
// in-memory workspace whose tools answer as the Agent CLI's do. The Rust twin
// is rust/tests/unit/pull_request_1188_teach_f.rs.

import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { WorkerHost } from '../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../js/agentic/node-host.mjs';
import {completeOwnedSourceReadFrame} from '../../../js/agentic/tool_result.mjs';

let planChatStep;
let quoteFault;
let quotedSegmentSpans;
let namesAsDestination;

before(async () => {
  await installNodeHost(new WorkerHost());
  ({ planChatStep } = await import('../../../js/agentic/planner.mjs'));
  ({ quoteFault, quotedSegmentSpans } = await import('../../../js/agentic/crate/normal_markov.mjs'));
  ({ namesAsDestination } = await import('../../../js/agentic/literal_write_guard.mjs'));
});

const TOOLS = ['bash', 'edit', 'glob', 'grep', 'list', 'read', 'write'];
const pathOf = (args) => args.filePath ?? args.file_path ?? args.path;

const agentRead = completeOwnedSourceReadFrame;
/** The Agent CLI's tools over an in-memory workspace; bash knows `sha256sum --`, `cat`, a word-for-word `perl -pi` and a passing `node --test`. */
function execute(files, tool, args) {
  if (tool === 'read') {
    const path = pathOf(args);
    return files.has(path) ? agentRead(files.get(path)) : `Error: File not found: ${path}`;
  }
  if (tool === 'write') {
    files.set(pathOf(args), args.content);
    return '';
  }
  if (tool === 'edit') {
    const path = pathOf(args);
    const text = files.get(path) ?? '';
    if (!text.includes(args.oldString)) return 'Error: oldString not found in content';
    if (text.indexOf(args.oldString) !== text.lastIndexOf(args.oldString)) return 'Error: Found multiple matches for oldString.';
    files.set(path, text.replace(args.oldString, () => args.newString));
    return '';
  }
  if (tool === 'bash') {
    if (args.command.startsWith('mkdir -p -- .formal-ai && (lock=')) {
      const directory = mkdtempSync(join(tmpdir(), 'formal-ai-map-events-'));
      try {
        mkdirSync(join(directory, '.formal-ai'));
        const eventPath = '.formal-ai/general-change-plan.lino';
        if (files.has(eventPath)) writeFileSync(join(directory, eventPath), files.get(eventPath));
        const output = execFileSync('/bin/sh', ['-c', args.command], { cwd: directory, encoding: 'utf8', timeout: 5000 });
        files.set(eventPath, readFileSync(join(directory, eventPath), 'utf8'));
        return output;
      } finally { rmSync(directory, { recursive: true, force: true }); }
    }
    const digest = /^sha256sum -- (\S+)$/u.exec(args.command);
    if (digest) return `${createHash('sha256').update(files.get(digest[1]) ?? '').digest('hex')}  ${digest[1]}\n`;
    const cat = /^cat (\S+)$/u.exec(args.command);
    if (cat) return files.get(cat[1]) ?? `cat: ${cat[1]}: No such file or directory`;
    // The file operations a copy recipe runs (G82).
    const exists = /^test (!\s)?-e (\S+)$/u.exec(args.command);
    if (exists) return files.has(exists[2]) === !exists[1] ? '' : 'Output: \nError: \nExit Code: 1';
    if (args.command === 'mkdir -p -- .') return '';
    const copy = /^cp (\S+) (\S+)$/u.exec(args.command);
    if (copy) {
      files.set(copy[2], files.get(copy[1]) ?? '');
      return '';
    }
    // A replace of every occurrence of a plain word (G84).
    const perl = /^perl -pi -e 's\/(\w+)\/(\w+)\/g' -- (\S+)$/u.exec(args.command);
    if (perl) {
      files.set(perl[3], (files.get(perl[3]) ?? '').split(perl[1]).join(perl[2]));
      return '';
    }
    // A suite slower than the driver's timeout comes back killed (G77).
    if (args.command === 'node --test slow.test.mjs') return 'Output: TAP version 13\nError: \nSignal: SIGTERM\nTimeout: 60000 ms';
    if (/^node --test \S+$/u.test(args.command)) return '# tests 1\n# pass 1\n# fail 0\n';
  }
  return `Error: ${tool} is not simulated`;
}

async function drive(prompt, workspace, maxSteps = 8) {
  const files = new Map(Object.entries(workspace));
  const messages = [{ role: 'user', content: prompt }];
  const commands = [];
  const calls = [];
  for (let step = 0; step < maxSteps; step += 1) {
    const plan = await planChatStep(messages, TOOLS);
    if (!plan || plan.kind === 'final') return { calls, commands, files, answer: plan ? plan.answer : null };
    const [call] = plan.calls;
    const args = JSON.parse(call.arguments);
    if (call.tool === 'bash') commands.push(args.command);
    const id = `call_${step}`;
    calls.push(call.tool);
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: call.tool, arguments: call.arguments } }] });
    messages.push({ role: 'tool', tool_call_id: id, content: execute(files, call.tool, args) });
  }
  return { calls, commands, files, answer: null };
}

const LEDGER = '| T208 | a | b |\n| T209 | c | d |\n';

describe('G71: a request whose quotes do not pair is declined, never acted on', () => {
  test('an escaped quote inside a quoted line names the problem and touches nothing', async () => {
    const prompt = "Insert the line '| T210 | asked \\'set the contents of note.txt to hello\\' | Pass |' after the line containing 'T209' in ledger.md.";
    const { calls, files, answer } = await drive(prompt, { 'ledger.md': LEDGER });
    assert.deepEqual(calls, []);
    assert.deepEqual([...files.keys()], ['ledger.md']);
    assert.equal(files.get('ledger.md'), LEDGER);
    assert.equal(answer, 'A backslash before a quote in this request (`\\\'set the contents of note.txt t`) leaves its quoted text unpaired, so I cannot tell the quoted text from the instruction, and nothing was done. Quote the text without backslashes, using «» or backticks when it holds quotes of its own.');
  });

  test('an opening quote that never closes is declined in the language of the request', async () => {
    const english = await drive("Replace 'x with y in f.txt.", { 'f.txt': 'x\n' });
    assert.deepEqual(english.calls, []);
    assert.equal(english.answer, "A quote in this request opens and never closes (`'x with y in f.txt.`), so I cannot tell the quoted text from the instruction, and nothing was done. Close the quote, or use «» or backticks when the text holds quotes of its own.");
    const russian = await drive("Замени 'x на y в f.txt.", { 'f.txt': 'x\n' });
    assert.equal(russian.answer, "Кавычка в этом запросе открывается и не закрывается (`'x на y в f.txt.`), поэтому я не могу отличить цитату от инструкции, и ничего не сделано. Закройте кавычку или используйте «» или обратные апострофы, если в тексте есть свои кавычки.");
  });

  test('quotes that pair, apostrophes and code literals holding quotes are not faults', () => {
    for (const prompt of [
      "Replace '\\' with '/' in p.txt.",
      "Replace 'C:\\dir\\' with 'D:\\' in p.txt.",
      "Replace `\\'` with `'` in f.js.",
      "What's in the users' files? Don't guess.",
      "Insert the line «a 'b' \"c\"» after the line 'x' in f.md.",
      "Append the line '- G1 \"Delete the line 'x'.\" -' to gaps.md.",
      'The 5" screen and the 6\' wall.',
      "rock 'n' roll",
    ]) assert.equal(quoteFault(prompt), null, prompt);
  });

  test('the same request with «» quotes is carried out', async () => {
    const { files } = await drive("Insert the line «| T210 | asked 'set the contents of note.txt to hello' | Pass |» after the line containing 'T209' in ledger.md.", { 'ledger.md': LEDGER });
    assert.equal(files.get('ledger.md'), `${LEDGER}| T210 | asked 'set the contents of note.txt to hello' | Pass |\n`);
    assert.ok(!files.has('note.txt'));
  });
});

describe('G70: both roots expand the seeded contractions, and no seed surface is written contracted', () => {
  const SEED = new URL('../../../data/seed/', import.meta.url);

  async function seededContractions() {
    const { readFileSync } = await import('node:fs');
    const pairs = [];
    let contracted = null;
    for (const line of readFileSync(new URL('languages.lino', SEED), 'utf8').split('\n')) {
      const match = /^\s*(contraction|expansion) "(.*)"$/u.exec(line);
      if (match && match[1] === 'contraction') contracted = match[2];
      else if (match && contracted !== null) {
        pairs.push([contracted, match[2]]);
        contracted = null;
      }
    }
    return pairs;
  }

  test('the agentic normalizer expands what languages.lino seeds', async () => {
    const { normalizePrompt } = await import('../../../js/agentic/crate/engine.mjs');
    assert.equal(normalizePrompt("I'm sure you can't, and it's what's left."), 'i am sure you cannot and it is what is left');
    assert.equal(normalizePrompt("Don't touch C++ files; they'll break."), 'do not touch cpp files they will break');
    assert.equal(normalizePrompt("Let's go"), 'let s go');
    for (const [contracted, expansion] of await seededContractions()) {
      assert.equal(normalizePrompt(contracted.replace(' ', "'")), expansion, contracted);
    }
  });

  test('a provider denial written with a contraction is a failure', async () => {
    const tools = ['bash', 'read', 'webfetch', 'websearch'];
    const messages = [{ role: 'user', content: 'Fetch https://example.test/x' }];
    const fetch = await planChatStep(messages, tools);
    assert.equal(fetch.calls[0].tool, 'webfetch');
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c0', type: 'function', function: { name: 'webfetch', arguments: fetch.calls[0].arguments } }] });
    messages.push({ role: 'tool', tool_call_id: 'c0', content: "You can't perform that action at this time." });
    const answer = await planChatStep(messages, tools);
    assert.match(answer.answer, /^The command failed: You can't perform that action at this time\./u);
  });

  test('no seed surface, phrase, cue or follow-up holds a seeded contraction written apart', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const pairs = await seededContractions();
    const contracted = [];
    for (const name of readdirSync(SEED).filter((file) => file.endsWith('.lino') && file !== 'languages.lino')) {
      readFileSync(new URL(name, SEED), 'utf8').split('\n').forEach((line, index) => {
        const match = /^\s*(?:text|phrase|cue|followup_request) "(.*)"$/u.exec(line);
        if (match && pairs.some(([pair]) => ` ${match[1]} `.includes(` ${pair} `))) contracted.push(`${name}:${index + 1}`);
      });
    }
    assert.deepEqual(contracted, []);
  });
});

describe('G69: an addition that quotes no text earns a question, never a write', () => {
  test('add, append and add-to-the-end with unquoted text ask what and where', async () => {
    for (const prompt of ['add hello to config.txt', 'append hello to config.txt', 'add hello to the end of config.txt']) {
      const { calls, files, answer } = await drive(prompt, { 'config.txt': 'a = 1\n' });
      assert.deepEqual(calls, [], prompt);
      assert.equal(files.get('config.txt'), 'a = 1\n', prompt);
      assert.equal(answer, 'What exact text should go into `config.txt`, and where? The request names the addition without quoting it, so I cannot tell the text to add from words that describe it, and nothing was changed. Quote the text and say where it goes, for example: Append the line «…» to config.txt.', prompt);
    }
  });

  test('a request that only names a function add is no addition', async () => {
    const { calls, files } = await drive('Create a test for add in t.mjs and run it.', { 'm.mjs': 'export const add = (a, b) => a + b;\n' });
    assert.ok(!calls.includes('write') && !calls.includes('edit'), calls.join(' '));
    assert.ok(!files.has('t.mjs'));
  });

  test('the quoted addition is appended', async () => {
    const { files } = await drive("Append the line 'b = 2' to config.txt.", { 'config.txt': 'a = 1\n' });
    assert.equal(files.get('config.txt'), 'a = 1\nb = 2\n');
  });
});

describe('G63: a backtick payload whose inner spans pair among themselves is one literal', () => {
  const REQ = '# req\nrow x here\n';

  test('a sentence break followed by more backtick spans keeps the whole replacement', async () => {
    const { calls, files, answer } = await drive('Replace `x` with `a `data/meta/p.lino` is b. It has c, each with an `e`: `any`, d.` in req.md.', { 'req.md': REQ });
    assert.deepEqual(calls, ['read', 'edit', 'bash']);
    assert.equal(files.get('req.md'), '# req\nrow a `data/meta/p.lino` is b. It has c, each with an `e`: `any`, d. here\n');
    assert.equal(answer, 'Replaced `x` with ``a `data/meta/p.lino` is b. It has c, each with an `e`: `any`, d.`` in `req.md` and observed the result.');
  });

  test('a payload ending in a backtick span names no target file', async () => {
    const { files } = await drive('Replace `x` with `a is b. It has `p.lino`` in req.md.', { 'req.md': REQ });
    assert.equal(files.get('req.md'), '# req\nrow a is b. It has `p.lino` here\n');
    assert.ok(!files.has('p.lino'));
  });
});

describe('T181: a correct Replace the edit tool answered quietly names the replacement', () => {
  test('an unquoted change is stated, not "completed without output"', async () => {
    const { calls, files, answer } = await drive('In greeting.txt, change hello to goodbye', { 'greeting.txt': 'hello world\n' });
    assert.deepEqual(calls, ['read', 'edit']);
    assert.equal(files.get('greeting.txt'), 'goodbye world\n');
    assert.equal(answer, 'Replaced `hello` with `goodbye` in `greeting.txt`; the edit tool reported no error.');
  });
});

describe('G78: a Replace whose new text holds the old one is a verified edit, never a refused whole-file write', () => {
  for (const [prompt, source, expected, answer] of [
    ["In s.txt replace 'key 3' with 'key 33'", 'a\nkey 3\nb\n', 'a\nkey 33\nb\n', 'Replaced `key 3` with `key 33` in `s.txt` and observed the result.'],
    ['Replace `run();` with `guard(); run();` in s.mjs.', 'if (a) {\n  run();\n}\n', 'if (a) {\n  guard(); run();\n}\n', 'Replaced `run();` with `guard(); run();` in `s.mjs` and observed the result.'],
  ]) {
    test(prompt, async () => {
      const name = prompt.includes('s.txt') ? 's.txt' : 's.mjs';
      const run = await drive(prompt, { [name]: source });
      assert.deepEqual(run.calls, ['read', 'edit', 'bash']);
      assert.equal(run.files.get(name), expected);
      assert.equal(run.answer, answer);
    });
  }
});

describe('G64: an append whose quoted payload names paths and positions appends it', () => {
  test('the payload is appended; no path inside it is read or run', async () => {
    const { calls, commands, files, answer } = await drive("Append the line 'D a.rs (one line at the start of x)' to c.md.", { 'c.md': '# claims\n', 'a.rs': 'fn a() {}\n' });
    assert.deepEqual(calls, ['read', 'edit', 'bash']);
    assert.deepEqual(commands, ['sha256sum -- c.md']);
    assert.equal(files.get('c.md'), '# claims\nD a.rs (one line at the start of x)\n');
    assert.equal(answer, 'Appended `D a.rs (one line at the start of x)` to the end of `c.md` and observed the result.');
  });
});

describe('G72: an anchor line found more than once is named, never reported as a failed verification', () => {
  test('the answer counts the anchor and nothing is edited', async () => {
    const source = 'a\nanchor\nb\nanchor\nc\n';
    const { calls, files, answer } = await drive("In g.txt, insert the line 'new' after the line 'anchor'.", { 'g.txt': source });
    assert.deepEqual(calls, ['read']);
    assert.equal(files.get('g.txt'), source);
    assert.equal(answer, 'The line `anchor` occurs 2 times in `g.txt`, so I cannot tell which one places the insert, and nothing was changed. Quote more of the line, or name it by its line number.');
  });
});

describe('G15: the plan event step says what it does, and a run from the repository root keeps the committed plan log', () => {
  test('the event preserves prior events and records a real append', async () => {
    const before = 'general_change_plan\n  id "previous"\n';
    const { files, calls } = await drive('Set the contents of x.txt to «hello»', { '.formal-ai/general-change-plan.lino': before });
    assert.ok(files.get('.formal-ai/general-change-plan.lino').startsWith(before));
    assert.deepEqual(calls, ['bash', 'write', 'bash']);
    assert.equal(files.get('x.txt'), 'hello');
    assert.match(files.get('.formal-ai/general-change-plan.lino'), /\n {4}action "append the composed plan to \.formal-ai\/general-change-plan\.lino"\n/u);
  });

  test('the unchanged original Write owns only its target and leaves prior journal bytes untouched', async () => {
    const prompt = 'Write hello to x.txt';
    const eventPath = '.formal-ai/general-change-plan.lino';
    const before = 'general_change_plan\n  id "previous"\n';
    const {files, calls, answer} = await drive(prompt, {[eventPath]: before});
    assert.deepEqual(calls, ['write', 'read']);
    assert.equal(files.get('x.txt'), 'hello');
    assert.equal(files.get(eventPath), before);
    assert.deepEqual([...files.keys()].sort(), [eventPath, 'x.txt']);
    const {renderSeededOutcome} = await import('../../../js/agentic/code_task.mjs');
    assert.equal(answer, renderSeededOutcome('coding_workspace_effect_observed', prompt, 'x.txt'));
  });

  test('the dogfood driver writes plan events under a git-ignored sandbox at the repository root', async () => {
    const { existsSync, readFileSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { execute, PLAN_EVENTS_SANDBOX, REPOSITORY_ROOT } = await import('../../../experiments/js_dogfood/drive.mjs');
    const committed = join(REPOSITORY_ROOT, '.formal-ai/teach-f-probe.lino');
    const sandboxed = join(PLAN_EVENTS_SANDBOX, 'teach-f-probe.lino');
    try {
      const result = execute(REPOSITORY_ROOT, { tool: 'write', arguments: JSON.stringify({ filePath: '.formal-ai/teach-f-probe.lino', content: 'event\n' }) });
      assert.equal(result, '');
      assert.ok(!existsSync(committed));
      assert.equal(readFileSync(sandboxed, 'utf8'), 'event\n');
    } finally {
      rmSync(sandboxed, { force: true });
    }
  });
});

describe('G73: a whole-line anchor that also ends another line is edited once', () => {
  const SOURCE = 'pub const A: &[&str] = &[`x`];\npub const T: &[u8] = &[\n    1,\n];\n';

  test('the edit widens back over the line before until its old text is unique', async () => {
    const { calls, files, answer } = await drive("Insert the line '    2,' before the line '];' in t.rs.", { 't.rs': SOURCE });
    assert.deepEqual(calls, ['read', 'edit', 'bash']);
    assert.equal(files.get('t.rs'), 'pub const A: &[&str] = &[`x`];\npub const T: &[u8] = &[\n    1,\n    2,\n];\n');
    assert.equal(answer, 'Inserted `    2,` before `];` in `t.rs` and observed the result.');
  });
});

describe('G74: an inserted line followed by an empty line keeps the empty line', () => {
  test('the empty line is written and stated', async () => {
    const { files, answer } = await drive("Insert the line 'pub mod cache;' followed by an empty line before the line 'use std::collections::BTreeMap;' in r.rs.",
      { 'r.rs': 'pub mod a;\nuse std::collections::BTreeMap;\n' });
    assert.equal(files.get('r.rs'), 'pub mod a;\npub mod cache;\n\nuse std::collections::BTreeMap;\n');
    assert.equal(answer, 'Inserted `pub mod cache;` before `use std::collections::BTreeMap;` in `r.rs` and observed the result.\nAdded an empty line to `r.rs` and observed the result.');
  });
});

describe('G25: a test asked for with no expected result is a question, never a bare interpreter run', () => {
  test('nothing is written or run', async () => {
    const { calls, files, answer } = await drive('Create a Python test for add in test_m.py and run it.', { 'm.py': 'def add(a, b):\n    return a + b\n' });
    assert.deepEqual(calls, []);
    assert.deepEqual([...files.keys()], ['m.py']);
    assert.equal(answer, 'What should the test in `test_m.py` check: which call, and what result? The request states no expected result, so nothing was written or run. Say what the function should return for which inputs.');
  });
});

describe('G75: a command is a listing or a search by its own word, never by a word in its operands', () => {
  async function quietRun(command) {
    const messages = [{ role: 'user', content: `Run ${command}` }];
    const plan = await planChatStep(messages, TOOLS);
    assert.equal(JSON.parse(plan.calls[0].arguments).command, command);
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c0', type: 'function', function: { name: 'bash', arguments: plan.calls[0].arguments } }] });
    messages.push({ role: 'tool', tool_call_id: 'c0', content: '' });
    return (await planChatStep(messages, TOOLS)).answer;
  }

  test('a silent sed on allowlist.txt is no empty folder', async () => {
    assert.equal(await quietRun("sed -i '' '/^a/d' allowlist.txt"), 'The command completed successfully without output.');
  });

  test('a silent ls is still an empty folder', async () => {
    assert.equal(await quietRun('ls empty'), 'This folder is empty.');
    assert.equal(await quietRun('ls'), 'This folder is empty.');
  });

  test('a file-creation task after a silent ls is created, never answered with the empty folder', async () => {
    const messages = [{ role: 'user', content: 'Create a file named notes.txt with the text hello.' }];
    messages.push({
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c0', type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: 'ls' }) } }],
    });
    messages.push({ role: 'tool', tool_call_id: 'c0', content: '' });
    const plan = await planChatStep(messages, TOOLS);
    assert.equal(plan.answer ?? null, null);
    assert.equal(plan.calls.length, 1);
    assert.equal(plan.calls[0].tool, 'write');
    assert.match(plan.calls[0].arguments, /notes\.txt/);
  });
});

describe('G51: a file inserted after an unquoted anchor line that follows another', () => {
  test('the unquoted line words are resolved to the lines they name', async () => {
    const { files, answer } = await drive('Insert the contents of rows.txt after the line row a that follows the line table u in f.lino.', {
      'f.lino': 'table t\n  row a\nend\ntable u\n  row a\nend\n',
      'rows.txt': '  row b\n  row c\n',
    });
    assert.equal(files.get('f.lino'), 'table t\n  row a\nend\ntable u\n  row a\n  row b\n  row c\nend\n');
    assert.equal(answer, 'Inserted `  row b\n  row c` after `row a` in `f.lino` and observed the result.');
  });
});

describe('G79: a Replace scoped to a part of the file', () => {
  const rows = 'const C = {\n  slug: "c",\n  run: "./main",\n};\nconst RUST = {\n  slug: "rust",\n  run: "./main",\n};\n';

  test('an old text found more than once is declined, naming the part', async () => {
    const { files, answer } = await drive('In rows.mjs, in the row whose slug is rust, replace `run: "./main",` with `run: "",`', { 'rows.mjs': rows });
    assert.equal(files.get('rows.mjs'), rows);
    assert.equal(answer, '`run: "./main",` occurs 2 times in `rows.mjs`, and I cannot tell which of them lie in the row whose slug is rust, so nothing was changed. Quote more of the text around the one to replace.');
  });

  test('an old text found once is replaced, the part notwithstanding', async () => {
    const { files } = await drive('In rows.mjs, in the row whose slug is rust, replace `slug: "rust",` with `slug: "rs",`', { 'rows.mjs': rows });
    assert.equal(files.get('rows.mjs'), rows.replace('slug: "rust"', 'slug: "rs"'));
  });

  test('words that name no part are no scope', async () => {
    const { files } = await drive('Please, in rows.mjs, replace `run: "./main",` with `run: "",`', { 'rows.mjs': rows });
    assert.equal(files.get('rows.mjs'), rows.replaceAll('run: "./main",', 'run: "",'));
  });
});

describe('G80: listed lines replaced as one block', () => {
  test('the three listed lines become the one new line at their indentation', async () => {
    const source = 'const KOTLIN = {\n  check: some(\n    "kotlinc Main.kt",\n  ),\n  run: "java",\n};\n';
    const { files, answer } = await drive('Replace the three lines `check: some(`, `"kotlinc Main.kt",` and `),` with the line `check: none,` in k.mjs', { 'k.mjs': source });
    assert.equal(files.get('k.mjs'), 'const KOTLIN = {\n  check: none,\n  run: "java",\n};\n');
    assert.equal(answer, 'Replaced `check: some(`, `"kotlinc Main.kt",`, `),` with `check: none,` in `k.mjs` and observed the result.');
  });
});

describe('G13: an assertion added in the test file\'s own form', () => {
  test('a file of assert.equal lines gets one more, and is run', async () => {
    const source = "import assert from 'node:assert/strict';\nimport { add } from './m.mjs';\n\ntest('add', () => {\n  assert.equal(add(1, 2), 3);\n});\n";
    const { files, calls, commands, answer } = await drive('Add an assertion that add(2, 2) equals 4 to m.test.mjs.', { 'm.test.mjs': source });
    assert.equal(files.get('m.test.mjs'), source.replace('3);\n', '3);\n  assert.equal(add(2, 2), 4);\n'));
    assert.deepEqual(calls, ['read', 'edit', 'bash']);
    assert.deepEqual(commands, ['node --test m.test.mjs']);
    assert.equal(answer, 'Added `assert.equal(add(2, 2), 4);` to `m.test.mjs` and ran `node --test m.test.mjs`.\n\n'
      + 'The `node --test m.test.mjs` command completed. Output:\n\n```text\n# tests 1\n# pass 1\n# fail 0\n```');
  });

  test('a file of expect lines gets an expect line', async () => {
    const source = "import { expect, test } from 'bun:test';\nimport { add } from './m.mjs';\n\ntest('add', () => {\n    expect(add(1, 2)).toBe(3);\n});\n";
    const { files } = await drive('Add an assertion that add(2, 2) equals 4 to m.test.mjs.', { 'm.test.mjs': source });
    assert.equal(files.get('m.test.mjs'), source.replace('3);\n', '3);\n    expect(add(2, 2)).toBe(4);\n'));
  });
});

describe('G25: a test written from a stated expectation', () => {
  test('a missing JavaScript test file is written around the one assertion, then run', async () => {
    const { files, calls, commands, answer } = await drive('Create a test for add in m.test.mjs that add(2, 3) returns 5, and run it.', { 'm.mjs': 'export function add(a, b) {\n  return a + b;\n}\n' });
    assert.equal(files.get('m.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from './m.mjs';\n\ntest('add', () => {\n  assert.equal(add(2, 3), 5);\n});\n");
    assert.deepEqual(calls, ['read', 'write', 'bash']);
    assert.deepEqual(commands, ['node --test m.test.mjs']);
    assert.equal(answer, 'Wrote `m.test.mjs` with `assert.equal(add(2, 3), 5);` and ran `node --test m.test.mjs`.\n\n'
      + 'The `node --test m.test.mjs` command completed. Output:\n\n```text\n# tests 1\n# pass 1\n# fail 0\n```');
  });

  test('a missing Python test file imports the function from the module its name names', async () => {
    const { files, commands } = await drive('Create a Python test for add in test_m.py that add(2, 3) returns 5, and run it.', { 'm.py': 'def add(a, b):\n    return a + b\n' });
    assert.equal(files.get('test_m.py'), 'from m import add\n\n\ndef test_add():\n    assert add(2, 3) == 5\n');
    assert.deepEqual(commands, ['python3 -m pytest test_m.py']);
  });

  test('a shell word inside the sentence is no command unless it is named as one', async () => {
    const { commands } = await drive('Please run the command ls in the terminal.', {}, 1);
    assert.deepEqual(commands, ['ls']);
  });
});

describe('G76: a backticked command followed by prose', () => {
  test('the leading code span is the command, never the sentence after it', async () => {
    const { commands } = await drive('Run `node --test x.test.js` and tell me whether every test passes.', {}, 1);
    assert.deepEqual(commands, ['node --test x.test.js']);
  });

  test('a command whose backticks do not pair is not run', async () => {
    const { commands, answer } = await drive('Run: echo `date and more', {}, 1);
    assert.deepEqual(commands, []);
    assert.equal(answer, 'A quote in this request opens and never closes (`` `date and more ``), so I cannot tell the quoted text from the instruction, and nothing was done. Close the quote, or use «» or backticks when the text holds quotes of its own.');
  });
});

describe('G77: a bash call killed at the timeout', () => {
  test('the answer states the kill and invents no exit code', async () => {
    const { commands, answer } = await drive('Run `node --test slow.test.mjs`.', {});
    assert.deepEqual(commands, ['node --test slow.test.mjs']);
    assert.match(answer, /^The command failed:/u);
    assert.match(answer, /TAP version 13/u);
    assert.match(answer, /Signal: SIGTERM/u);
    assert.match(answer, /Timeout: 60000 ms/u);
    assert.doesNotMatch(answer, /Exit Code|Report issue|Would you like/u);
  });
});

// Agentic diagnostics cannot ask a question; interactive reporting retains its invitation.
test('G77: timeout diagnostics retain a nonempty harness error without inventing an exit code', async () => {
  const { renderFailure } = await import('../../../js/agentic/tool_result.mjs');
  const detail = 'Output: TAP version 13\nError: harness terminated the slow command\nSignal: SIGTERM\nTimeout: 60000 ms';
  const answer = renderFailure('bash', detail, 'Run \u0060node --test slow.test.mjs\u0060.');
  assert.match(answer, /harness terminated the slow command/u);
  assert.match(answer, /TAP version 13/u);
  assert.match(answer, /Signal: SIGTERM/u);
  assert.match(answer, /Timeout: 60000 ms/u);
  assert.doesNotMatch(answer, /Exit Code|Report issue|Would you like/u);
});

test('G77: explicit interactive reporting still appends the diagnostic invitation', async () => {
  const { appendInvitation } = await import('../../../js/agentic/crate/failure_reporting.mjs');
  const diagnostic = 'The command failed: Signal: SIGTERM\nTimeout: 60000 ms';
  assert.equal(appendInvitation(diagnostic, 'en'), diagnostic + '\n\n'
    + 'I detected a failure while working on this request. Would you like me to prepare an issue report with the diagnostic context? Reply \u0060Report issue\u0060.');
});

describe('G81: a line moved so that it follows another', () => {
  test('the line named by its start is moved after the line named by its start', async () => {
    const { files, answer } = await drive('In f.md move the line that starts with «- alpha» so that it follows the line that starts with «- gamma».', {
      'f.md': '# T\n\n- alpha one\n- beta two\n- gamma three\n',
    });
    assert.equal(files.get('f.md'), '# T\n\n- beta two\n- gamma three\n- alpha one\n');
    assert.equal(answer, 'Moved `- alpha` after `- gamma` in `f.md` and observed the result.');
  });
});

describe('G83: a file name that holds the word line', () => {
  for (const name of ['x-line.lino', 'line-budget.lino']) {
    test(`a Replace in ${name} is a text replace, not a line replace`, async () => {
      const { files, answer } = await drive(`In ${name} replace «file» with «zzz».`, { [name]: 'a check-file-size b\nrun check\n' });
      assert.equal(files.get(name), 'a check-zzz-size b\nrun check\n');
      assert.equal(answer, `Replaced \`file\` with \`zzz\` in \`${name}\` and observed the result.`);
    });
  }
});

describe('G82: a copy followed by edits of the copy', () => {
  test('the copy is made, then the replacements, each as it would be alone', async () => {
    const { files, answer } = await drive('Copy a.lino to b.lino. In b.lino replace «x» with «y», replace «p» with «q», and replace «m» with «n».', {
      'a.lino': 'x one\np two\nm three\n',
    }, 14);
    assert.equal(files.get('a.lino'), 'x one\np two\nm three\n');
    assert.equal(files.get('b.lino'), 'y one\nq two\nn three\n');
    assert.equal(answer, 'Completed the action `cp a.lino b.lino` and verified it with `test -e b.lino`, `test -e a.lino`.\n\n'
      + 'Made 3 replacements in `b.lino`, in order: `x` → `y`, `p` → `q`, `m` → `n`; and observed the result.');
  });
});

describe('G86: guillemets nested inside a guillemet payload', () => {
  const request = 'Insert the line «| T3 | In f.md move the line that starts with «- alpha» after «- gamma». |» after the line containing «| T2 |» in l.md.';

  test('pairs as a stack: the inner pairs are part of the payload', () => {
    assert.deepEqual(quotedSegmentSpans(request).map((segment) => segment.text),
      ['| T3 | In f.md move the line that starts with «- alpha» after «- gamma». |', '| T2 |']);
  });

  test('the row is inserted into the named file, and no other file is written', async () => {
    const { files, answer } = await drive(request, { 'l.md': '| T1 | a |\n| T2 | b |\n' });
    assert.deepEqual([...files.keys()], ['l.md']);
    assert.equal(files.get('l.md'), '| T1 | a |\n| T2 | b |\n| T3 | In f.md move the line that starts with «- alpha» after «- gamma». |\n');
    assert.equal(answer, 'Inserted `| T3 | In f.md move the line that starts with «- alpha» after «- gamma». |` after `| T2 |` in `l.md` and observed the result.');
  });

  test('an outer guillemet whose stack never empties is declined as unpaired', async () => {
    const { files, answer } = await drive('Insert the line «| T3 | a «b» c after the line containing «| T2 |» in l.md.', { 'l.md': '| T2 | b |\n' });
    assert.deepEqual([...files.keys()], ['l.md']);
    assert.equal(answer, 'A quote in this request opens and never closes (`«| T3 | a «b» c after the line c`), so I cannot tell the quoted text from the instruction, and nothing was done. Close the quote, or use «» or backticks when the text holds quotes of its own.');
  });

  test('a write never targets a path named only inside quoted text', () => {
    assert.equal(namesAsDestination('Insert the line «see f.md» in l.md.', 'f.md'), false);
    assert.equal(namesAsDestination('Insert the line «see f.md» in l.md.', 'l.md'), true);
    assert.equal(namesAsDestination("Create 'notes.txt' containing hi", 'notes.txt'), true);
  });
});

describe('G84: a replace asked for everywhere', () => {
  for (const cue of ['everywhere', 'in all occurrences', 'throughout the file']) {
    test(`"${cue}" is no part of the new text, and every occurrence is replaced`, async () => {
      const { files, answer } = await drive(`In f.txt replace «a» with «b» ${cue}.`, { 'f.txt': 'a x a\ny a\n' });
      assert.equal(files.get('f.txt'), 'b x b\ny b\n');
      assert.equal(answer, 'Replaced `a` with `b` in `f.txt` and observed the result.');
    });
  }

  test('a cue word inside the quotes is part of the text', async () => {
    const { files } = await drive('In f.txt replace «a» with «b everywhere».', { 'f.txt': 'a x\n' });
    assert.equal(files.get('f.txt'), 'b everywhere x\n');
  });

  test('the cue is seeded in every registered language', async () => {
    const { withoutAllOccurrenceCues } = await import('../../../js/agentic/write_request.mjs');
    for (const request of ['В f.txt замени «a» на «b» везде.', 'f.txt में «a» को «b» से हर जगह बदलो।', '在 f.txt 中将 «a» 替换为 «b» 所有出现处。',
      'En f.txt reemplaza «a» por «b» en todas partes.']) {
      const blanked = withoutAllOccurrenceCues(request);
      assert.equal(blanked.length, request.length);
      assert.doesNotMatch(blanked, /везде|हर जगह|所有出现处|en todas partes/u);
    }
  });
});

describe('G87: a replace asked again after its old text is gone', () => {
  test('the new text already there: the replacement is already made', async () => {
    const { files, answer, calls } = await drive('In g.txt replace «x» with «y».', { 'g.txt': 'a y b\n' });
    assert.equal(files.get('g.txt'), 'a y b\n');
    assert.deepEqual(calls.filter((call) => call !== 'read'), []);
    assert.equal(answer, '`g.txt` already holds `y` and no `x`: the replacement is already made, and nothing changed.');
  });

  test('neither text there: the old text does not occur', async () => {
    const { answer } = await drive('In g.txt replace «q» with «z».', { 'g.txt': 'a y b\n' });
    assert.equal(answer, '`q` does not occur in `g.txt`, so nothing was changed.');
  });

  test('a line replace whose line is gone is answered the same way', async () => {
    const { answer } = await drive('In g.txt replace the line «nope» with the line «z».', { 'g.txt': 'a y b\n' });
    assert.equal(answer, '`nope` does not occur in `g.txt`, so nothing was changed.');
  });
});

describe('G84: the dogfood driver never prints a bare null answer', () => {
  test('a session cut by the step budget says so', async () => {
    const { drive: driveSession, unanswered } = await import('../../../experiments/js_dogfood/drive.mjs');
    const looping = async () => ({ kind: 'tools', calls: [{ tool: 'list', arguments: '{"path":"."}' }] });
    const cut = await driveSession(looping, process.cwd(), 'Copy a to b.', { steps: 2 });
    assert.equal(cut.answer, null);
    assert.equal(cut.stop, 'steps');
    assert.equal(unanswered(cut.stop, 2, cut.transcript.length),
      '(no answer: the 2-step budget ran out after 2 tool calls, before the task finished; run again with a larger --steps)');
    const silent = await driveSession(async () => null, process.cwd(), 'x', { steps: 2 });
    assert.equal(silent.stop, 'no-plan');
    assert.equal(unanswered(silent.stop, 2, 0), '(no answer: the planner planned no step after 0 tool calls)');
  });
});

describe('G85: numbered lines moved to another file', () => {
  const A = 'l1\nl2\nl3\nl4\nl5\n';
  const B = 'b1\n';

  test('the range is appended to the destination, then removed from the source; no file is renamed', async () => {
    const { files, answer, commands } = await drive('Move lines 2-3 of a.md to the end of b.md.', { 'a.md': A, 'b.md': B }, 12);
    assert.equal(files.get('a.md'), 'l1\nl4\nl5\n');
    assert.equal(files.get('b.md'), 'b1\nl2\nl3\n');
    assert.ok(commands.every((command) => !/^(mv|cp) /u.test(command)), commands.join('\n'));
    assert.equal(answer, 'Moved lines 2-3 of `a.md` to the end of `b.md` and observed the result.');
  });

  test('the destination is the path after the cue, wherever the source is named', async () => {
    const { files, answer } = await drive('In a.md move lines 2 to 3 to the start of b.md.', { 'a.md': A, 'b.md': B }, 12);
    assert.equal(files.get('a.md'), 'l1\nl4\nl5\n');
    assert.equal(files.get('b.md'), 'l2\nl3\nb1\n');
    assert.equal(answer, 'Moved lines 2-3 of `a.md` to the start of `b.md` and observed the result.');
  });

  test('one line, asked in Russian', async () => {
    const { files, answer } = await drive('Перенеси строку 4 из a.md в конец b.md.', { 'a.md': A, 'b.md': B }, 12);
    assert.equal(files.get('a.md'), 'l1\nl2\nl3\nl5\n');
    assert.equal(files.get('b.md'), 'b1\nl4\n');
    assert.equal(answer, 'Перенёс строку 4 из `a.md` в конец `b.md` и проверил результат.');
  });

  test('a range past the end of the source changes nothing and says why', async () => {
    const { files, answer, calls } = await drive('Move lines 7-9 of a.md to the end of b.md.', { 'a.md': A, 'b.md': B }, 12);
    assert.deepEqual(calls, ['read']);
    assert.equal(files.get('b.md'), B);
    assert.equal(answer, '`a.md` has 5 lines, so it has no lines 7-9 to move, and nothing was changed.');
  });

  test('a file move without line numbers is still a file move', async () => {
    const { commands } = await drive('Move a.md to c.md.', { 'a.md': A }, 4);
    assert.ok(commands.includes('test -e a.md'), commands.join('\n'));
  });
});

describe('G88, G89, G91: replace lists', () => {
  test('G89: a list whose file is named last makes every replacement', async () => {
    const { files, answer } = await drive("Replace ', two:' with ', TWO:' and replace ', three:' with ', THREE:' in m.js.", {
      'm.js': 'const m = { one: 1, two: 2, three: 3 };\n',
    });
    assert.equal(files.get('m.js'), 'const m = { one: 1, TWO: 2, THREE: 3 };\n');
    assert.equal(answer, 'Made 2 replacements in `m.js`, in order: `, two:` → `, TWO:`, `, three:` → `, THREE:`; and observed the result.');
  });

  test('G88: new texts that spell a newline as an escape are a list too', async () => {
    const { files } = await drive("In m.js, replace ', two:' with ',\\n  two:' and replace ', three:' with ',\\n  three:'.", {
      'm.js': 'const m = { one: 1, two: 2, three: 3 };\n',
    });
    assert.equal(files.get('m.js'), 'const m = { one: 1,\n  two: 2,\n  three: 3 };\n');
  });

  test('G91: an edit naming several files is declined, naming them, and changes nothing', async () => {
    const { files, answer, calls } = await drive('Replace «x» with «y» in p.txt and in q.txt.', { 'p.txt': 'a x\n', 'q.txt': 'b x\n' });
    assert.deepEqual(calls, []);
    assert.equal(files.get('p.txt'), 'a x\n');
    assert.equal(files.get('q.txt'), 'b x\n');
    assert.equal(answer, 'This edit names several files (`p.txt`, `q.txt`), and one edit request changes one file, so nothing was changed. '
      + 'Ask for the edit once for each file.');
  });
});

describe('G92: the answer follows the request, not its quoted payload', () => {
  test('an English replace whose new text is Spanish is answered in English', async () => {
    const { files, answer } = await drive('In r.md replace «old» with «la página está aquí».', { 'r.md': '| R1 | old |\n' });
    assert.equal(files.get('r.md'), '| R1 | la página está aquí |\n');
    assert.equal(answer, 'Replaced `old` with `la página está aquí` in `r.md` and observed the result.');
  });
});
