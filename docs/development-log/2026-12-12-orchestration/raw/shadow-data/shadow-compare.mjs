#!/usr/bin/env bun
/**
 * $-driven Formal AI vs Qwen gap comparison harness (bun-first, D78).
 *
 * Runs each task through the `$` start-command with shadow mode enabled, so the
 * task is mirrored to BOTH configured targets (formal-ai and qwen) and a log is
 * saved per target into a per-task folder. Then it parses both logs, extracts
 * each model's answer, and classifies the outcome so we can see exactly where
 * Formal AI falls short of Qwen on the same task.
 *
 * Output: a JSONL gap report (one row per task) + a human summary. The JSONL is
 * the raw comparison data that feeds the teaching dataset and the bulk-fix list.
 *
 * Usage: bun shadow-compare.mjs [tasks-file]
 *   tasks-file: one task per line (lines starting with # are ignored).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SHADOW_DATA = process.env.SHADOW_DATA ||
  '/home/konard/Archive/tmp/opencode/shadow-data';
const OUT = process.env.GAP_OUT ||
  '/home/konard/Archive/tmp/opencode/gap-report.jsonl';
const TASK_TIMEOUT_MS = Number(process.env.TASK_TIMEOUT_MS || 90000);

// Default curated task set: a spread of task shapes that probe the same
// capability gaps (reasoning/QA, file inspection, command execution, code
// understanding, and an agentic write) so we can compare like-for-like.
const DEFAULT_TASKS = [
  'A function doubles its input. What is the output for input 7? Explain the reasoning step by step.',
  'Count how many lines are in the file /etc/hostname and print the count.',
  'List the files in the current directory.',
  'Explain what a shadow-mode MIRROR wrapper does and its key design property.',
  'What is the capital of France? Answer in one sentence.',
  'Write the text GAP-PROBE-OK into a file named gap-probe.txt in the current directory.',
];

function slugify(text) {
  // Mirror start-command's slug rule closely enough to locate the folder; if it
  // mismatches we fall back to "newest folder" detection.
  let slug = String(text).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length === 0) slug = 'task';
  if (slug.length < 3) {
    const mid = Math.ceil(slug.length / 2);
    slug = `${slug.slice(0, mid)}-_-${slug.slice(mid)}`;
  }
  return slug;
}

function parseShadowLog(logPath) {
  let raw;
  try { raw = fs.readFileSync(logPath, 'utf8'); }
  catch { return { status: 'no-file', content: '', reasoning: '', error: 'no log file' }; }
  const statusMatch = raw.match(/Status:\s*(\d+)/);
  const errMatch = raw.match(/Error:\s*(.+)/);
  if (errMatch && !statusMatch) {
    return { status: 'error', content: '', reasoning: '', error: errMatch[1].trim() };
  }
  const status = statusMatch ? statusMatch[1] : '?';
  const bodyMatch = raw.match(/Status:\s*\d+\s*\n\n([\s\S]*?)\n\n====/);
  if (!bodyMatch) return { status, content: '', reasoning: '', error: 'no JSON body' };
  try {
    const json = JSON.parse(bodyMatch[1].trim());
    const msg = json.choices && json.choices[0] && json.choices[0].message;
    if (!msg) return { status, content: '', reasoning: '', error: 'no message' };
    return {
      status,
      content: msg.content || '',
      reasoning: msg.reasoning_content || '',
      error: '',
    };
  } catch (e) {
    return { status, content: '', reasoning: '', error: 'parse: ' + e.message };
  }
}

function newestTaskDir() {
  const entries = fs.readdirSync(SHADOW_DATA, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ name: d.name, mtime: fs.statSync(path.join(SHADOW_DATA, d.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return entries.length ? path.join(SHADOW_DATA, entries[0].name) : null;
}

function latestLog(dir, target) {
  const tdir = path.join(dir, target);
  if (!fs.existsSync(tdir)) return null;
  const logs = fs.readdirSync(tdir).filter((f) => f.endsWith('.log')).sort();
  return logs.length ? path.join(tdir, logs[logs.length - 1]) : null;
}

function classify(formal, qwen) {
  // Did formal-ai bail into the unknown-handler capability explanation?
  const formalBailed =
    formal.content.trim() === '' ||
    /wasn't sure how to handle|explained what I can do|could not determine/i
      .test(formal.content + ' ' + formal.reasoning);
  const qwenAnswered = qwen.content.trim() !== '' && !qwen.error;
  let verdict;
  if (formal.error) verdict = 'formal-ai-error';
  else if (qwen.error) verdict = 'qwen-error';
  else if (formalBailed && qwenAnswered) verdict = 'gap-formal-ai-bailed';
  else if (!formalBailed && qwenAnswered) verdict = 'both-answered';
  else if (formalBailed && !qwenAnswered) verdict = 'both-bailed';
  else verdict = 'mixed';
  return { verdict, formalBailed, qwenAnswered };
}

function runTask(task) {
  const before = newestTaskDir();
  let exitCode = 0;
  try {
    execFileSync('$', [task], {
      env: { ...process.env, START_SHADOW_MODE: '1' },
      timeout: TASK_TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    exitCode = e.status == null ? -1 : e.status;
  }
  // Locate the folder: prefer slug match, else newest.
  const slug = slugify(task);
  let dir = path.join(SHADOW_DATA, slug);
  if (!fs.existsSync(dir) || (before && dir === before && fs.readdirSync(dir).length === 0)) {
    dir = newestTaskDir() || dir;
  }
  const formalLog = latestLog(dir, 'formal-ai');
  const qwenLog = latestLog(dir, 'qwen');
  const formal = formalLog ? parseShadowLog(formalLog) : { status: '-', content: '', reasoning: '', error: 'no formal-ai log' };
  const qwen = qwenLog ? parseShadowLog(qwenLog) : { status: '-', content: '', reasoning: '', error: 'no qwen log' };
  const { verdict, formalBailed, qwenAnswered } = classify(formal, qwen);
  return {
    task,
    dir: path.basename(dir),
    exitCode,
    formal: { status: formal.status, contentLen: formal.content.length, reasoningLen: formal.reasoning.length, bailed: formalBailed, error: formal.error, contentHead: formal.content.slice(0, 200) },
    qwen: { status: qwen.status, contentLen: qwen.content.length, reasoningLen: qwen.reasoning.length, answered: qwenAnswered, error: qwen.error, contentHead: qwen.content.slice(0, 200) },
    verdict,
  };
}

function main() {
  const tasksFile = process.argv[2];
  let tasks = DEFAULT_TASKS;
  if (tasksFile && fs.existsSync(tasksFile)) {
    tasks = fs.readFileSync(tasksFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
  }
  const rows = [];
  for (const task of tasks) {
    process.stderr.write(`running: ${task.slice(0, 60)}...\n`);
    const row = runTask(task);
    rows.push(row);
    process.stderr.write(`  -> ${row.verdict} (formal ${row.formal.contentLen}c, qwen ${row.qwen.contentLen}c)\n`);
  }
  // Append JSONL
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const lines = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.appendFileSync(OUT, lines);
  // Summary
  const tally = {};
  for (const r of rows) tally[r.verdict] = (tally[r.verdict] || 0) + 1;
  process.stdout.write('\n=== GAP SUMMARY ===\n');
  for (const [k, n] of Object.entries(tally)) process.stdout.write(`  ${k}: ${n}\n`);
  process.stdout.write(`\nrows appended to ${OUT}\n`);
  for (const r of rows) {
    if (r.verdict === 'gap-formal-ai-bailed') {
      process.stdout.write(`\nGAP: ${r.task.slice(0, 70)}\n  formal-ai bailed (content=${r.formal.contentLen}, reasoning=${r.formal.reasoningLen}); qwen answered (${r.qwen.contentLen}c)\n`);
    }
  }
}

main();