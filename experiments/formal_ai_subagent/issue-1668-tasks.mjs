#!/usr/bin/env node
// Issue #1668: small coding tasks for this pull request, delegated to the
// JavaScript Formal AI through the dogfood driver
// (experiments/js_dogfood/drive.mjs). The sub-agent loop is described in
// experiments/formal_ai_subagent/README.md. Each task runs in a fresh sandbox
// under sandboxes/issue-1668/<id>/ holding copies of the files it touches,
// and a check reads the answer or the files the task changed.
//
// Usage: node experiments/formal_ai_subagent/issue-1668-tasks.mjs [--only id,id] [--verbose]
// Prints one PASS/FAIL line per task. Exits 1 if any task fails.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SANDBOXES = join(ROOT, 'experiments/formal_ai_subagent/sandboxes/issue-1668');
const DRIVER = join(ROOT, 'experiments/js_dogfood/drive.mjs');
const FORM = 'rust/src/cli_report_form.rs';

const answerOf = (output) => output.split('== answer ==\n')[1]?.trim() ?? '';
const fileIn = (dir, name) => readFileSync(join(dir, name), 'utf8');

/** Each task: the files to copy, the instruction, and a check of the outcome. */
const TASKS = [
  {
    id: 'value-of-constant',
    files: [FORM],
    prompt: 'Read cli_report_form.rs and tell me the value of URL_SAFETY_MARGIN.',
    check: ({ answer }) => answer === 'Value of `URL_SAFETY_MARGIN` in `cli_report_form.rs`: 16',
  },
  {
    id: 'first-line',
    files: [FORM],
    prompt: 'Print the first line of cli_report_form.rs.',
    check: ({ answer }) => answer.includes('//! Prefilled GitHub issue form for `formal-ai report create-issue` (#1668).'),
  },
  {
    id: 'line-slice',
    files: [FORM],
    prompt: 'Show lines 13-16 of cli_report_form.rs.',
    check: ({ answer }) => answer.includes('const GITHUB_URL_LIMIT: usize = 8192;')
      && answer.includes('const URL_SAFETY_MARGIN: usize = 16;') && !answer.includes('const CODE_FENCE'),
  },
  {
    id: 'find-usages',
    files: [FORM],
    prompt: 'Find all usages of url_fits in cli_report_form.rs.',
    check: ({ answer }) => (answer.match(/url_fits/g) ?? []).length >= 3,
  },
  {
    id: 'replace-literal',
    files: [FORM],
    prompt: "In cli_report_form.rs replace 'URL_SAFETY_MARGIN: usize = 16' with 'URL_SAFETY_MARGIN: usize = 32'.",
    check: ({ dir }) => fileIn(dir, 'cli_report_form.rs').includes('URL_SAFETY_MARGIN: usize = 32;')
      && !fileIn(dir, 'cli_report_form.rs').includes('URL_SAFETY_MARGIN: usize = 16;'),
  },
  {
    id: 'create-file',
    files: [],
    prompt: "Create a file named notes.md with the text '# Issue 1668 case study'.",
    check: ({ dir }) => fileIn(dir, 'notes.md').trim() === '# Issue 1668 case study',
  },
  {
    id: 'append-gap',
    files: ['experiments/formal_ai_subagent/gaps.md'],
    prompt: "Append the line '- G133 (ISSUE-1668; FIXED) value requests kept the sentence period.' to gaps.md.",
    check: ({ dir }) => fileIn(dir, 'gaps.md').trimEnd()
      .endsWith('- G133 (ISSUE-1668; FIXED) value requests kept the sentence period.'),
  },
  {
    id: 'count-lines',
    files: [FORM],
    prompt: 'How many lines does cli_report_form.rs have?',
    check: ({ answer }) => answer.includes(String(readFileSync(join(ROOT, FORM), 'utf8').split('\n').length - 1)),
  },
  {
    id: 'list-files',
    files: [FORM, 'rust/src/cli_error.rs'],
    prompt: 'List the files in this folder.',
    check: ({ answer }) => answer.includes('cli_report_form.rs') && answer.includes('cli_error.rs')
      && !answer.includes('failed'),
  },
  {
    id: 'run-test',
    files: ['rust/tests/web/issue-1668/markdown-headings.test.mjs'],
    setup: (dir) => writeFileSync(join(dir, 'probe.test.mjs'),
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('one', () => assert.equal(1 + 1, 2));\n"),
    prompt: 'Run node --test probe.test.mjs and tell me whether it passes.',
    check: ({ calls, answer }) => calls.some((call) => call.startsWith('>> bash')
      && call.includes('"command":"node --test probe.test.mjs"')) && /pass 1\b/.test(answer) && /fail 0\b/.test(answer),
  },
  {
    id: 'insert-after-line',
    files: [FORM],
    prompt: "In cli_report_form.rs insert the line '// The URL GitHub accepts.' after the line 'use std::time::Duration;'.",
    check: ({ dir }) => fileIn(dir, 'cli_report_form.rs').includes('use std::time::Duration;\n// The URL GitHub accepts.\n'),
  },
  {
    id: 'rename-function',
    files: [FORM],
    prompt: 'Rename the function url_fits to fits_github_url in cli_report_form.rs.',
    check: ({ dir }) => {
      const text = fileIn(dir, 'cli_report_form.rs');
      return !/\burl_fits\b/.test(text) && (text.match(/\bfits_github_url\b/g) ?? []).length === 3;
    },
  },
  {
    id: 'value-question',
    files: [FORM],
    prompt: 'What is the value of GITHUB_URL_LIMIT in cli_report_form.rs?',
    check: ({ answer }) => answer === 'Value of `GITHUB_URL_LIMIT` in `cli_report_form.rs`: 8192',
  },
  {
    id: 'set-value',
    files: [FORM],
    prompt: 'Change the value of URL_SAFETY_MARGIN to 32 in cli_report_form.rs.',
    check: ({ dir }) => fileIn(dir, 'cli_report_form.rs').includes('const URL_SAFETY_MARGIN: usize = 32;'),
  },
  {
    id: 'delete-line',
    files: [FORM],
    prompt: "Delete the line 'use std::time::Duration;' from cli_report_form.rs.",
    check: ({ dir }) => !fileIn(dir, 'cli_report_form.rs').includes('use std::time::Duration;')
      && fileIn(dir, 'cli_report_form.rs').includes('use std::process::Command;'),
  },
  {
    id: 'replace-all-identifier',
    files: [FORM],
    prompt: 'Replace every occurrence of CODE_FENCE with MARKDOWN_FENCE in cli_report_form.rs.',
    check: ({ dir }) => !fileIn(dir, 'cli_report_form.rs').includes('CODE_FENCE')
      && (fileIn(dir, 'cli_report_form.rs').match(/MARKDOWN_FENCE/g) ?? []).length === 3,
  },
  {
    id: 'show-function',
    files: [FORM],
    prompt: 'Show the function url_fits from cli_report_form.rs.',
    check: ({ answer }) => answer.includes('fn url_fits(url: &str) -> bool {')
      && answer.includes('GITHUB_URL_LIMIT - URL_SAFETY_MARGIN') && !answer.includes('fn cut_body'),
  },
  {
    id: 'list-functions',
    files: [FORM],
    prompt: 'List the functions defined in cli_report_form.rs.',
    check: ({ answer }) => ['gh_signed_in', 'prefilled_issue_url', 'url_fits', 'cut_body', 'form_url']
      .every((name) => answer.includes(name)) && !answer.includes('//! Prefilled'),
  },
  {
    id: 'grep-folder',
    files: [FORM, 'rust/src/cli_report.rs', 'rust/src/cli_error.rs'],
    prompt: 'Which files in this folder mention gh_signed_in?',
    check: ({ answer }) => answer.includes('cli_report_form.rs') && answer.includes('cli_report.rs')
      && !answer.includes('cli_error.rs'),
  },
  {
    id: 'related-files',
    files: [FORM, 'rust/src/cli_report.rs', 'rust/src/cli_error.rs'],
    prompt: 'Which files are related to gh_signed_in?',
    check: ({ answer }) => answer.includes('cli_report_form.rs') && answer.includes('cli_report.rs')
      && !answer.includes('cli_error.rs'),
  },
  {
    id: 'create-module',
    files: [],
    prompt: 'Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.',
    check: async ({ dir }) => (await import(join(dir, 'sum.mjs'))).sum(2, 3) === 5,
  },
  {
    id: 'add-doc-comment',
    files: [FORM],
    prompt: "In cli_report_form.rs add the comment '/// Whether a URL fits GitHub's limit.' above the line 'fn url_fits(url: &str) -> bool {'.",
    check: ({ dir }) => fileIn(dir, 'cli_report_form.rs')
      .includes("/// Whether a URL fits GitHub's limit.\nfn url_fits(url: &str) -> bool {"),
  },
  {
    id: 'count-occurrences',
    files: [FORM],
    prompt: 'How many times does form_url appear in cli_report_form.rs?',
    check: ({ answer }) => /\b4\b/.test(answer),
  },
];

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const verbose = args.includes('--verbose');
let failed = 0;
for (const task of TASKS.filter((entry) => only === null || only.includes(entry.id))) {
  const dir = join(SANDBOXES, task.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const file of task.files) cpSync(join(ROOT, file), join(dir, file.split('/').at(-1)));
  task.setup?.(dir);
  const run = spawnSync(process.execPath, [DRIVER, '--dir', '.', '--steps', '8', task.prompt],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  writeFileSync(join(dir, 'drive.log'), output);
  const calls = output.split('\n').filter((line) => line.startsWith('>> '));
  let passed = false;
  try {
    passed = run.status === 0 && await task.check({ answer: answerOf(output), dir, calls });
  } catch {
    passed = false;
  }
  if (!passed) failed += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${task.id}: ${task.prompt}`);
  if (!passed || verbose) console.log(`  calls: ${calls.join(' | ').slice(0, 300)}\n  answer: ${answerOf(output).slice(0, 300)}`);
}
process.exit(failed === 0 ? 0 : 1);
