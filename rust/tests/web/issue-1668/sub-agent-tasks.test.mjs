// Issue #1668: small coding tasks given to the JavaScript Formal AI as a
// sub-agent (experiments/formal_ai_subagent/issue-1668-tasks.mjs) that failed
// at first. Each case pins the planner decision that was wrong; the Rust twins
// are named next to each case.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { shellCommandForTask } from '../../../../js/agentic/shell_command.mjs';
import { proseWords } from '../../../../js/agentic/crate/language.mjs';

let planner;

before(async () => {
  await installNodeHost(new WorkerHost());
  planner = await import('../../../../js/agentic/planner.mjs');
});

const AGENT_TOOLS = ['read', 'edit', 'write', 'bash'];

/** The single call a planned step makes. */
function onlyCall(plan) {
  assert.equal(plan && plan.kind, 'tool_calls', JSON.stringify(plan));
  assert.equal(plan.calls.length, 1);
  return plan.calls[0];
}

/** Record `call` as made and answered with `result`. */
function pushResult(messages, id, call, result) {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: call.tool, arguments: call.arguments } }] });
  messages.push({ role: 'tool', tool_call_id: id, name: call.tool, content: result });
}

/** The call planned once `task` read `path` and got `source`. */
async function stepAfterRead(task, source) {
  const messages = [{ role: 'user', content: task }];
  const read = onlyCall(await planner.planChatStep(messages, AGENT_TOOLS));
  assert.equal(read.tool, 'read', task);
  pushResult(messages, 'read_source', read, source);
  return planner.planChatStep(messages, AGENT_TOOLS);
}

describe('issue #1668 sub-agent tasks', () => {
  // Twin: `a_joiner_and_a_prose_clause_end_an_unquoted_command` in
  // rust/tests/integration/issue_749_shell_routing.rs.
  it('run-test: a joiner followed by a prose clause ends an unquoted command', () => {
    assert.equal(shellCommandForTask('Run node --test probe.test.mjs and tell me whether it passes.'),
      'node --test probe.test.mjs');
    assert.equal(shellCommandForTask('Run cargo test then tell me what it printed'), 'cargo test');
    // A joiner inside the command's own arguments stays: no prose clause follows it.
    assert.equal(shellCommandForTask('execute echo salt and pepper'), 'echo salt and pepper');
    // Quotes and shell operators are the shell's syntax.
    assert.equal(shellCommandForTask("Run echo 'a and tell me it all' && ls"), "echo 'a and tell me it all' && ls");
  });

  // Twin: `unquoted_code_identifiers_after_an_occurrence_cue_are_replaced_everywhere`
  // in rust/tests/unit/agentic-coding/issue_848_coding_ladder.rs.
  it('replace-all-identifier: unquoted code identifiers after an occurrence cue are replaced everywhere', async () => {
    const source = 'const CODE_FENCE: &str = "```";\nlet a = CODE_FENCE;\nlet b = CODE_FENCE;\n';
    for (const task of ['Replace every occurrence of CODE_FENCE with MARKDOWN_FENCE in form.rs.',
      'Replace all occurrences of CODE_FENCE with MARKDOWN_FENCE in form.rs']) {
      const rewrite = onlyCall(await stepAfterRead(task, source));
      assert.equal(JSON.parse(rewrite.arguments).command,
        "perl -pi -e 's/\\bCODE_FENCE\\b/MARKDOWN_FENCE/g' -- form.rs", task);
    }
  });
  // Twin: `source_questions_read_the_file_and_answer_about_its_source` in
  // rust/tests/unit/agentic-coding/file_read_tool_calls.rs.
  it('show-function, list-functions, count-occurrences: source questions read the file and answer about it', async () => {
    const source = [
      'use std::process::Command;', '', '// fn commented_out(x: u8) {}', '', '/// Whether a URL fits.',
      'fn url_fits(url: &str) -> bool {', '    url.len() <= LIMIT', '}', '',
      'pub fn form_url(body: &str) -> String {', '    let form_urls = vec![body];', '    form_url_base(form_urls)', '}', '',
    ].join('\n');
    const shown = '`url_fits` in `form.rs` (lines 5-8):\n\n```text\n/// Whether a URL fits.\n'
      + 'fn url_fits(url: &str) -> bool {\n    url.len() <= LIMIT\n}\n```';
    for (const [task, expected] of [
      ['Show the function url_fits from form.rs.', shown],
      ['Покажи функцию url_fits из form.rs', shown],
      ['List the functions defined in form.rs.', 'Functions declared in `form.rs` (2):\n\n- `url_fits`\n- `form_url`'],
      ['How many times does form_url appear in form.rs?', '`form_url` occurs 1 time(s) in `form.rs`.'],
      ['¿Cuántas veces aparece url_fits en form.rs?', '`url_fits` occurs 1 time(s) in `form.rs`.'],
      ["How many times does 'form_url' appear in form.rs?", '`form_url` occurs 1 time(s) in `form.rs`.'],
      ['Show the function missing_one from form.rs.', 'No single function `missing_one` is declared in `form.rs`.'],
    ]) {
      const messages = [{ role: 'user', content: task }];
      const read = onlyCall(await planner.planChatStep(messages, ['read', 'bash']));
      assert.equal(read.tool, 'read', task);
      assert.equal(JSON.parse(read.arguments).path, 'form.rs', task);
      pushResult(messages, 'read_source', read, source);
      const plan = await planner.planChatStep(messages, ['read', 'bash']);
      assert.equal(plan?.kind, 'final', `${task}: ${JSON.stringify(plan)}`);
      assert.equal(plan.answer, expected, task);
    }
  });
  // Twin: `above_and_below_place_a_line_like_before_and_after` in
  // rust/tests/unit/agentic-coding/pull_request_1188_edit_composer_gaps.rs.
  it('add-doc-comment: "above" and "below" place a line like "before" and "after"', async () => {
    const source = 'use std::time::Duration;\n\nfn url_fits(url: &str) -> bool {\n}\n';
    for (const [task, old, replacement] of [
      ["In form.rs add the comment '/// Whether a URL fits.' above the line 'fn url_fits(url: &str) -> bool {'.",
        'fn url_fits(url: &str) -> bool {', '/// Whether a URL fits.\nfn url_fits(url: &str) -> bool {'],
      ["In form.rs add the line '// y' below the line 'use std::time::Duration;'.",
        'use std::time::Duration;', 'use std::time::Duration;\n// y'],
      ["В form.rs добавь строку '// x' над строкой 'fn url_fits(url: &str) -> bool {'.",
        'fn url_fits(url: &str) -> bool {', '// x\nfn url_fits(url: &str) -> bool {'],
      ["En form.rs añade la línea '// x' encima de la línea 'fn url_fits(url: &str) -> bool {'.",
        'fn url_fits(url: &str) -> bool {', '// x\nfn url_fits(url: &str) -> bool {'],
    ]) {
      const edit = onlyCall(await stepAfterRead(task, source));
      assert.equal(edit.tool, 'edit', task);
      const args = JSON.parse(edit.arguments);
      assert.deepEqual([args.oldString, args.newString], [old, replacement], task);
    }
  });
  // Twin: `which_files_mention_a_name_greps_it_in_every_language` in
  // rust/tests/unit/pull_request_1188_workspace_search.rs.
  it('grep-folder: "which files mention / are related to" greps the name in every language', async () => {
    const tools = ['bash', 'edit', 'grep', 'list', 'read', 'write'];
    const listed = 'Found 1 line(s) mentioning `gh_signed_in` in `.`:\n- `rust/src/cli_error.rs:12`: fn gh_signed_in() {';
    for (const task of ['Which files mention gh_signed_in?', 'Which files are related to gh_signed_in?',
      'Какие файлы упоминают gh_signed_in?', 'Какие файлы связаны с gh_signed_in?',
      'किन फ़ाइलों में gh_signed_in का उल्लेख है?', 'कौन सी फ़ाइलें gh_signed_in से संबंधित हैं?',
      '哪些文件提到gh_signed_in？', '哪些文件与gh_signed_in相关？',
      '¿Qué archivos mencionan gh_signed_in?', '¿Qué archivos están relacionados con gh_signed_in?']) {
      const messages = [{ role: 'user', content: task }];
      const grep = onlyCall(await planner.planChatStep(messages, tools));
      assert.equal(grep.tool, 'grep', task);
      assert.deepEqual(JSON.parse(grep.arguments), { path: '.', pattern: '\\bgh_signed_in\\b' }, task);
      if (!task.startsWith('Which')) continue;
      // Claude Code's Grep and ripgrep print `path:line:text` rows.
      pushResult(messages, 'grep_hits', grep, 'rust/src/cli_error.rs:12:fn gh_signed_in() {');
      const plan = await planner.planChatStep(messages, tools);
      assert.equal(plan?.kind, 'final', `${task}: ${JSON.stringify(plan)}`);
      assert.equal(plan.answer, listed, task);
    }
  });
  // Twin: `a_listing_that_names_an_error_file_is_no_failure` in
  // rust/tests/unit/pull_request_1188_workspace_search.rs.
  it('list-files: a listing that names cli_error.rs is shown, not reported as a failure', async () => {
    const tools = ['bash', 'edit', 'grep', 'list', 'read', 'write'];
    const messages = [{ role: 'user', content: 'List the files in this directory.' }];
    const list = onlyCall(await planner.planChatStep(messages, tools));
    assert.equal(list.tool, 'list');
    pushResult(messages, 'listing', list, 'cli_error.rs\nmain.rs');
    const plan = await planner.planChatStep(messages, tools);
    assert.equal(plan?.kind, 'final', JSON.stringify(plan));
    assert.equal(plan.answer, 'The `list` command completed. Output:\n\n```text\ncli_error.rs\nmain.rs\n```');
  });
  // Twin: `a_tag_wrapped_tool_error_keeps_its_failure_word` in
  // rust/tests/unit/pull_request_1188_workspace_search.rs.
  it('list-files: leaving identifiers out of prose keeps a word glued to a markup tag', () => {
    assert.equal(proseWords('cli_error.rs'), '');
    assert.match(proseWords('<tool_use_error>Error writing file</tool_use_error>'), /\bError writing file\b/);
    assert.match(proseWords('{"error":"file_not_found"}'), /"error"/);
  });
  // Twin: `a_described_function_is_no_literal_file_content` in
  // rust/tests/unit/agentic-coding/file_creation_writes.rs.
  it('create-module: a described function is not written as the file content', async () => {
    const { composeGeneralChangePlan } = await import('../../../../js/agentic/general_planner.mjs');
    const tools = ['bash', 'edit', 'grep', 'list', 'read', 'write'];
    for (const task of ['Create a file sum.mjs with a function sum that returns the sum of a and b.',
      'Создай файл sum.mjs с функцией sum, которая возвращает сумму a и b.',
      'Crea el archivo sum.mjs con una función sum que devuelve la suma de a y b.']) {
      assert.equal(composeGeneralChangePlan(task), null, task);
      const plan = await planner.planChatStep([{ role: 'user', content: task }], tools);
      assert.ok(!plan?.calls?.some((call) => call.tool === 'write'), `${task}: ${JSON.stringify(plan)}`);
    }
    // Content a content noun or a qualifier introduces is still stored as stated.
    for (const [task, content] of [
      ['Create a file notes.md with the text a function sum that returns a sum.', 'a function sum that returns a sum.'],
      ['Create hello.txt with hello world', 'hello world'],
      // A quoted payload is stored even when it starts with a code construct.
      ["Write 'function f() {}' to f.js", 'function f() {}'],
      ['Создай файл notes.md с текстом «функцией sum»', 'функцией sum']]) {
      assert.equal(composeGeneralChangePlan(task)?.content, content, task);
    }
  });
  // Twin: `a_declared_module_names_the_function_it_exports` in
  // rust/tests/unit/agentic-coding/issue_1668_declared_module.rs.
  it('create-module (G133): a module declared before its function is written and checked', async () => {
    const { closedArithmeticDeclaration } = await import('../../../../js/agentic/module_function.mjs');
    const { checkTask, specifyTask } = await import('../../../../js/agentic/task_acceptance.mjs');
    const task = 'Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.';
    for (const owned of [task, task.replace('JavaScript ', ''), task.replace('Create', 'Write'),
      task.replace('a + b', 'a * b')]) assert.equal(closedArithmeticDeclaration(owned), true, owned);
    // Every word outside the declaration is seeded; anything else stays refused.
    for (const refused of [task + ' Deploy it.', 'Do not write. ' + task, task.replace(/\.$/u, ' and run it.'),
      task.replace('JavaScript', 'Python'), task.replace('file ', ''), task.replace('a + b', 'a + c'),
      task.replace('exports', 'deletes'), task.replace('Create', 'I will create'),
      task.replace('sum.mjs', 'sum.mjs and other.mjs'), task.replace('a + b', 'a + b quickly'), task + '"']) {
      assert.equal(closedArithmeticDeclaration(refused), false, refused);
      const plan = await planner.planChatStep([{ role: 'user', content: refused }], AGENT_TOOLS);
      assert.ok(!plan?.calls?.some((call) => ['write', 'edit', 'bash'].includes(call.tool)), `${refused}: ${JSON.stringify(plan)}`);
    }
    // The owned flow reads the module, writes the declared function and checks it.
    const messages = [{ role: 'user', content: task }];
    const results = { read: 'Error: File not found: sum.mjs', write: 'Wrote file successfully.', bash: '' };
    const called = [];
    let plan = await planner.planChatStep(messages, AGENT_TOOLS);
    while (plan?.kind === 'tool_calls' && called.length < 6) {
      const call = onlyCall(plan);
      called.push([call.tool, JSON.parse(call.arguments)]);
      pushResult(messages, `call_${called.length}`, call, results[call.tool]);
      plan = await planner.planChatStep(messages, AGENT_TOOLS);
    }
    assert.deepEqual(called.map(([tool]) => tool), ['read', 'write', 'bash']);
    assert.equal(called[1][1].path, 'sum.mjs');
    assert.equal(called[1][1].content, 'export function sum(a, b) {\n  return a + b;\n}\n');
    assert.equal(called[2][1].command, 'node --check sum.mjs');
    assert.equal(plan?.kind, 'final');
    assert.match(plan.answer, /^Created and verified `sum\.mjs`/u);
    assert.doesNotMatch(plan.answer, /not complete|contradicted/u);
    // `.mjs` is a seeded JavaScript suffix, so the program file is the requested one.
    const specification = specifyTask(task);
    const report = checkTask(specification, { task_identity: specification.task_identity,
      files: [{ path: 'sum.mjs', source: called[1][1].content }], program_path: 'sum.mjs' });
    assert.deepEqual(report.verdicts.map(({ verdict, justification }) => `${verdict} ${justification}`),
      ['discharged extension_matches']);
    assert.equal(report.complete, true);
  });
});
