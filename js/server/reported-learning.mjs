// The dreaming queue for reported conversations (issue #1668): the twin of
// rust/src/dreaming_runtime/reported_learning.rs (`queue_directory`,
// `record_path`, `enqueue`, `queued_items`, `drain`, `record_block`).
//
// `formal-ai context learn` and `POST /v1/conversations/{id}/learn` drop the
// reported conversation into a queue beside the memory log and return at once.
// The dreaming thread drains it whenever the core is idle. Each item is one
// lossless `formal-ai-log-v1` dialog record, so the Rust and JavaScript servers
// drain each other's queue. Each drained item leaves a reviewable
// `reported_conversation` block in `<memory>.reported-learning.lino`.

import fs from 'node:fs';
import path from 'node:path';

import { decodeDialogTyped, encodeDialogTyped } from '../logging/typed-codec.mjs';
import { writeAtomic } from './memory-store.mjs';
import { learnFromReportedConversation, learningRunLinksNotation } from './self-improvement.mjs';

const ITEM_EXTENSION = '.lino';
const REJECTED_EXTENSION = '.rejected';

/** Rust `Path::with_extension`. */
function withExtension(file, extension) {
  const current = path.extname(file);
  return `${file.slice(0, file.length - current.length)}.${extension}`;
}

/** Mirrors `queue_directory`: `memory.dreaming-queue/`. */
export function queueDirectory(memoryPath) {
  return withExtension(memoryPath, 'dreaming-queue');
}

/** Mirrors `record_path`: `memory.reported-learning.lino`. */
export function reportedLearningRecordPath(memoryPath) {
  return withExtension(memoryPath, 'reported-learning.lino');
}

/** Mirrors `is_safe_dialog_name`. */
function isSafeDialogName(dialog) {
  return typeof dialog === 'string' && /^[A-Za-z0-9_-]+$/u.test(dialog);
}

/**
 * Mirrors `enqueue`: queue one reported conversation for the next dreaming
 * pass. Reporting the same dialog again replaces its queued item.
 */
export function enqueueReportedConversation(memoryPath, dialog, context) {
  if (!isSafeDialogName(dialog)) throw new Error(`unsafe_dialog_path: ${dialog}`);
  const file = path.join(queueDirectory(memoryPath), `${dialog}${ITEM_EXTENSION}`);
  const line = encodeDialogTyped({ dialog_id: dialog, context });
  fs.mkdirSync(queueDirectory(memoryPath), { recursive: true });
  writeAtomic(file, `${line}\n`);
  return file;
}

/** Mirrors `queued_items`: the queued items, sorted by path. */
export function queuedItems(memoryPath) {
  let names;
  try {
    names = fs.readdirSync(queueDirectory(memoryPath));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((name) => path.extname(name) === ITEM_EXTENSION)
    .map((name) => path.join(queueDirectory(memoryPath), name))
    .sort();
}

/** Mirrors `record_block`. */
export function reportedConversationBlock(dialog, learning) {
  let out = 'reported_conversation\n';
  out += `  dialog "${dialog}"\n`;
  out += `  learning_trace_found "${learning !== null}"\n`;
  if (learning !== null) {
    // Rust `str::lines`: a trailing newline does not open an empty last line.
    const lines = learningRunLinksNotation(learning).split('\n');
    if (lines.at(-1) === '') lines.pop();
    for (const line of lines) out += `  ${line}\n`;
  }
  return out;
}

function splitItem(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return null;
  if (!isSafeDialogName(item.dialog_id) || !('context' in item)) return null;
  return [item.dialog_id, item.context];
}

function appendRecord(memoryPath, block) {
  const file = reportedLearningRecordPath(memoryPath);
  let document = '';
  try {
    document = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  writeAtomic(file, document + block);
}

/**
 * Mirrors `drain`: learn from every queued conversation, stopping as soon as
 * `shouldYield()` reports foreground work. A malformed item is renamed to
 * `*.rejected` and the drain continues.
 */
export function drainReportedConversations(memoryPath, shouldYield = () => false) {
  const outcome = { processed: 0, rule_proposals: 0, rejected: 0 };
  for (const item of queuedItems(memoryPath)) {
    if (shouldYield()) break;
    let split = null;
    try {
      split = splitItem(decodeDialogTyped(fs.readFileSync(item, 'utf8').trimEnd()));
    } catch {
      split = null;
    }
    if (split === null) {
      fs.renameSync(item, withExtension(item, REJECTED_EXTENSION.slice(1)));
      outcome.rejected += 1;
      continue;
    }
    const [dialog, context] = split;
    const staged = learnFromReportedConversation(context);
    appendRecord(memoryPath, reportedConversationBlock(dialog, staged ? staged.learning : null));
    fs.rmSync(item);
    outcome.processed += 1;
    outcome.rule_proposals += staged ? staged.learning.proposals.length : 0;
  }
  return outcome;
}
