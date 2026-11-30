// Human-readable URLs for display (issue #1668).
// Mirrors `readable_url` and `readable_urls` in rust/src/protocol/readable_url.rs.
//
// Only percent-escapes that spell a complete, valid non-ASCII UTF-8 sequence
// are decoded; ASCII escapes such as `%20`, `%28` or `%2F` stay encoded because
// decoding them would change where the URL ends or what it points at. Fenced
// code blocks and inline code spans are copied unchanged.

const ESCAPE_RUN = /(?:%[89A-Fa-f][0-9A-Fa-f])+/gu;
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Decode the non-ASCII UTF-8 percent-escapes of one URL for display. */
export function readableUrl(url) {
  return String(url).replace(ESCAPE_RUN, (run) => {
    const bytes = Uint8Array.from(run.slice(1).split('%'), (pair) => Number.parseInt(pair, 16));
    try {
      const text = decoder.decode(bytes);
      return /\p{Cc}/u.test(text) ? run : text;
    } catch {
      return run;
    }
  });
}

const URL_IN_PROSE = /https?:\/\/[^\s"<>`]+/gu;
const LICENCE_DEED = /^(https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[^/]+\/[0-9.]+)\/([)\].,;:!?»]*)$/u;

/** Creative Commons deeds are cited without their trailing slash. */
function canonicalLicenceUrl(url) {
  return url.replace(LICENCE_DEED, '$1$2');
}

/** Rewrite every `http(s)://` URL in prose to its readable form. */
export function readableUrls(text) {
  if (!String(text).includes('%') && !String(text).includes('creativecommons.org/')) return text;
  let inFence = false;
  return String(text).split(/(?<=\n)/u).map((line) => {
    if (line.trimStart().startsWith('```')) { inFence = !inFence; return line; }
    if (inFence) return line;
    return line.split('`').map((segment, index) => (index % 2 === 1 ? segment : segment.replace(URL_IN_PROSE, (url) => canonicalLicenceUrl(readableUrl(url))))).join('`');
  }).join('');
}
