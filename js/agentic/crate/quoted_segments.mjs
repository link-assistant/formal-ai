// Shared quote-span parser; no planner or message-reader dependencies.
import { isAsciiAlphanumeric } from '../ascii_character.mjs';

export const quotePairs = [
  ['```', '```'], ["'", "'"], ['"', '"'], ['`', '`'], ['«', '»'],
  ['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['《', '》'],
];

/**
 * Mirrors `fn quoted_segment_spans`: `{text, start, end}` with `start` at the
 * opening delimiter and `end` just past the closing one.
 * @param {string} text
 */
export function quotedSegmentSpans(text) {
  const result = [];
  const candidates = quotePairs.map(([open, close]) => nextCompletePair(text, 0, open, close));
  let cursor = 0;
  while (cursor < text.length) {
    const next = nextDelimiter(text, cursor, candidates);
    if (!next) break;
    const [openAt, open, close, contentEnd] = next;
    const contentStart = openAt + open.length;
    const segmentEnd = contentEnd + close.length;
    result.push({ text: text.slice(contentStart, contentEnd), start: openAt, end: segmentEnd });
    cursor = segmentEnd;
  }
  return result;
}

function nextDelimiter(text, cursor, candidates) {
  let best = null;
  for (const [index, [open, close]] of quotePairs.entries()) {
    const previous = candidates[index];
    // A later cursor cannot uncover a complete pair preceding this candidate.
    const found = previous && previous[0] < cursor ? nextCompletePair(text, cursor, open, close) : previous;
    candidates[index] = found;
    if (!found) continue;
    if (best === null || found[0] < best[0] || (found[0] === best[0] && found[1].length > best[1].length)) best = found;
  }
  if (best && best[1] === '```') {
    const fence = /^`{3,}/u.exec(text.slice(best[0]))[0];
    const end = closingDelimiter(text, best[0] + fence.length, fence, fence);
    return end === null ? null : [best[0], fence, fence, end];
  }
  return best;
}

/** Rust built-in `str::chars().next_back()` on the prefix up to a UTF-16 offset. */
export function previousChar(text, index) {
  const before = Array.from(text.slice(0, index).slice(-2));
  return before[before.length - 1];
}

function nextCompletePair(text, cursor, open, close) {
  let from = cursor;
  for (;;) {
    const openAt = text.indexOf(open, from);
    if (openAt < 0) return null;
    const previousIsAsciiWord = open === "'" && isAsciiAlphanumeric(previousChar(text, openAt));
    const contentStart = openAt + open.length;
    const end = previousIsAsciiWord ? null : closingDelimiter(text, contentStart, open, close);
    if (end !== null) return [openAt, open, close, end];
    from = contentStart;
  }
}

/**
 * Mirrors `fn closing_delimiter`: the first close that is not an apostrophe
 * inside a word, or, for a single quote, the one that closes a payload quoting
 * a single-quoted literal of its own (`'- G1 "Delete the line 'x'." -'`,
 * PR #1188 G61): a quote with a space before it and a word character after it
 * opens a nested literal there, and the payload closes after that literal
 * does. When such nesting never closes, the first close stands.
 */
function closingDelimiter(text, cursor, open, close) {
  if (close === "'") return nestedClosingDelimiter(text, cursor) ?? plainClosingDelimiter(text, cursor, close);
  return open === close ? plainClosingDelimiter(text, cursor, close) : stackedClosingDelimiter(text, cursor, open, close);
}

/**
 * Mirrors `fn stacked_closing_delimiter`: the close of a pair whose marks
 * differ (`«…»`, `“…”`, `「…」`), counted as a stack -- an inner `«…»` is part
 * of the payload (PR #1188 G86) -- or null when the stack never empties.
 */
function stackedClosingDelimiter(text, cursor, open, close) {
  let depth = 0;
  let from = cursor;
  for (;;) {
    const closeAt = text.indexOf(close, from);
    if (closeAt < 0) return null;
    const openAt = text.indexOf(open, from);
    if (openAt >= 0 && openAt < closeAt) {
      depth += 1;
      from = openAt + open.length;
    } else if (depth === 0) {
      return closeAt;
    } else {
      depth -= 1;
      from = closeAt + close.length;
    }
  }
}

function plainClosingDelimiter(text, cursor, close) {
  let from = cursor;
  for (;;) {
    const closeAt = text.indexOf(close, from);
    if (closeAt < 0) return null;
    const afterClose = closeAt + close.length;
    const isAsciiApostrophe = close === "'"
      && isAsciiAlphanumeric(previousChar(text, closeAt))
      && isAsciiAlphanumeric(Array.from(text.slice(afterClose, afterClose + 2))[0]);
    if (!isAsciiApostrophe) return closeAt;
    from = afterClose;
  }
}

/** Mirrors `fn nested_closing_delimiter`. */
function nestedClosingDelimiter(text, cursor) {
  let depth = 0;
  let from = cursor;
  for (;;) {
    const closeAt = text.indexOf("'", from);
    if (closeAt < 0) return null;
    from = closeAt + 1;
    const before = previousChar(text, closeAt);
    const after = Array.from(text.slice(from, from + 2))[0];
    if (isAsciiAlphanumeric(before) && isAsciiAlphanumeric(after)) continue;
    if (before !== undefined && /\s/u.test(before) && isAsciiAlphanumeric(after)) depth += 1;
    else if (depth === 0) return closeAt;
    else depth -= 1;
  }
}
