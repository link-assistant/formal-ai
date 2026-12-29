// Questions about one named source file that its read answers without
// printing the whole file (issue #1668): the function a name declares, the
// functions the file declares, and how many times a name occurs in it.
// Mirrors rust/src/agentic_coding/file_read/source_query.rs.

import { cleanFileToken, looksLikeLocalFilePath } from '../file_read.mjs';
import { wordsForRole } from '../crate/seed_meanings.mjs';
import { quotedSegments } from '../crate/normal_markov.mjs';
import { splitWhitespace } from '../write_str.mjs';
import { agenticMessage } from '../messages.mjs';
import { declarationSpan, functionDeclarations } from '../workspace_change.mjs';

const SHOW_CUE = 'source-declaration-show-cue';
const LIST_CUE = 'source-declarations-list-cue';
const COUNT_CUE = 'source-occurrence-count-cue';

/** `SourceQuery` constructors (`enum SourceQuery`). */
export const SourceQuery = Object.freeze({
  declaration: (name) => ({ kind: 'declaration', name }),
  Declarations: Object.freeze({ kind: 'declarations' }),
  occurrences: (name) => ({ kind: 'occurrences', name }),
});

/**
 * Mirrors `fn source_query_for`: `{path, query}` for the one file `prompt`
 * names and the question it asks about it, or null.
 */
export function sourceQueryFor(prompt) {
  const lower = prompt.toLowerCase();
  if (lower.length !== prompt.length) return null;
  const paths = [];
  for (const token of splitWhitespace(prompt)) {
    const path = cleanFileToken(token);
    if (looksLikeLocalFilePath(path) && !paths.includes(path)) paths.push(path);
  }
  if (paths.length !== 1) return null;
  const [path] = paths;
  if (cueSpan(lower, LIST_CUE) !== null) return { path, query: SourceQuery.Declarations };
  const counts = cueSpan(lower, SHOW_CUE) === null;
  const span = cueSpan(lower, counts ? COUNT_CUE : SHOW_CUE);
  if (span === null) return null;
  const quoted = counts
    ? quotedSegments(prompt).find((segment) => segment !== '' && cleanFileToken(segment) !== path) ?? null
    : null;
  const subject = quoted ?? namedIdentifier(prompt, path, span);
  if (subject === null) return null;
  return { path, query: counts ? SourceQuery.occurrences(subject) : SourceQuery.declaration(subject) };
}

/** Mirrors `fn cue_span`: the earliest, then longest, whole-word surface of `role`. */
function cueSpan(lower, role) {
  const wordAt = (character) => character !== undefined && /[\p{L}\p{N}]/u.test(character) && !spaceless(character);
  let best = null;
  for (const surface of wordsForRole(role).map((word) => word.toLowerCase()).filter((word) => word !== '')) {
    for (let start = lower.indexOf(surface); start !== -1; start = lower.indexOf(surface, start + 1)) {
      const end = start + surface.length;
      if (wordAt(lower[start - 1]) || wordAt(lower[end])) continue;
      if (best === null || start < best[0] || (start === best[0] && end > best[1])) best = [start, end];
    }
  }
  return best;
}

/** Mirrors `fn spaceless`: a script written without spaces between words. */
function spaceless(character) {
  return character >= '぀' && character <= '鿿';
}

/** Mirrors `fn named_identifier`. */
function namedIdentifier(prompt, path, [start, end]) {
  const functionWords = wordsForRole('request_function_word').map((word) => word.toLowerCase());
  const names = (text) => text.split(path).join(' ').split(/[^A-Za-z0-9_]/u)
    .filter((run) => /^[A-Za-z_]/u.test(run) && !functionWords.includes(run.toLowerCase()));
  const after = names(prompt.slice(end));
  const before = names(prompt.slice(0, start));
  // A name spelled as code (`form_url`, `parseArgs`) beats a plain word such as
  // the Spanish verb in "cuántas veces aparece form_url en x.rs".
  const code = (name) => /[_0-9A-Z]/u.test(name.slice(1));
  return after.find(code) ?? before.findLast(code) ?? after[0] ?? before.at(-1) ?? null;
}

/** Mirrors `fn source_query_answer`: the answer to `query` over the file at `path`. */
export function sourceQueryAnswer(query, path, content) {
  const keywords = wordsForRole('function_declaration_keyword');
  const sourceLines = content.split(/(?<=\n)/u).filter((line) => line !== '');
  const declared = (line) => (['//', '#', '*', '/*'].some((lead) => line.trimStart().startsWith(lead))
    ? [] : functionDeclarations(line, keywords));
  switch (query.kind) {
    case 'declaration': {
      const { name } = query;
      const headers = sourceLines.map((line, index) => [index, line])
        .filter(([, line]) => declared(line).includes(name)).map(([index]) => index);
      const span = headers.length === 1 ? declarationSpan(sourceLines, headers[0]) : null;
      if (span === null) return agenticMessage('source-declaration-absent', { name, path });
      const [first, last] = span;
      return agenticMessage('source-declaration-shown', {
        name, path, first: first + 1, last: last + 1, lines: sourceLines.slice(first, last + 1).join('').trimEnd(),
      });
    }
    case 'declarations': {
      const names = [];
      for (const line of sourceLines) {
        for (const name of declared(line)) if (!names.includes(name)) names.push(name);
      }
      if (names.length === 0) return agenticMessage('source-declarations-absent', { path });
      return agenticMessage('source-declarations-listed', {
        path, count: names.length, names: names.map((name) => `- \`${name}\``).join('\n'),
      });
    }
    default:
      return agenticMessage('source-occurrences-counted', { name: query.name, path, count: occurrences(content, query.name) });
  }
}

/** Mirrors `fn occurrences`: whole words for an identifier, else every match. */
function occurrences(content, needle) {
  const word = (character) => character !== undefined && /[A-Za-z0-9_]/u.test(character);
  const identifier = /^[A-Za-z0-9_]*$/u.test(needle);
  let count = 0;
  for (let at = content.indexOf(needle); at !== -1 && needle !== ''; at = content.indexOf(needle, at + needle.length)) {
    if (!identifier || (!word(content[at - 1]) && !word(content[at + needle.length]))) count += 1;
  }
  return count;
}
