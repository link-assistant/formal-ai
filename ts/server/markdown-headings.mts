// Markdown headings for clients that print them literally (issue #1668).
// Mirrors rust/src/protocol/markdown_headings.rs.
//
// Claude Code renders `## Steps` as a bold line; the codex TUI (0.166.0) prints
// the `##` prefix verbatim. For a client listed in `literalHeadingClients`
// (data/meta/request-context.json), recognised by the block it injects
// (data/seed/caller-context.lino), a heading falls back to a bold line, or to
// its bare title when plain text was asked for. Fenced code stays unchanged.
import { callerContextBlocks, plainText } from './chat-request.mjs';

const CODE_FENCE = '```';

/** `prints_literal_headings`: a message carries a block one of `clients` injects. */
export function printsLiteralHeadings(messages, clients) {
  const markers = callerContextBlocks()
    .filter((block) => block.clients.some((client) => clients.includes(client)))
    .map((block) => `<${block.tag}>`);
  return markers.length > 0
    && messages.some((message) => markers.some((marker) => plainText(message.content).includes(marker)));
}

/** `heading_title`: the title of an ATX heading line, if `line` is one. */
function headingTitle(line) {
  const found = /^ {0,3}#{1,6}[ \t](.*)$/u.exec(line);
  if (!found) return null;
  const title = found[1].trim();
  // A closing sequence (`## Title ##`) is markup; a `#` ending a word (`## C#`) is not.
  const unclosed = title.replace(/#+$/u, '');
  const result = unclosed === '' || /[ \t]$/u.test(unclosed) ? unclosed.trimEnd() : title;
  return result === '' ? null : result;
}

/** `flatten_headings`: rewrite ATX headings as bold lines or bare titles. */
export function flattenHeadings(text, bold) {
  let inFence = false;
  return String(text).split(/(?<=\n)/u).map((line) => {
    if (line.trimStart().startsWith(CODE_FENCE)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    const body = line.replace(/[\r\n]+$/u, '');
    const title = headingTitle(body);
    if (title === null) return line;
    return `${bold ? `**${title}**` : title}${line.slice(body.length)}`;
  }).join('');
}
