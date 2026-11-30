// Issue #1668: the codex TUI prints `## Как какать` and `### Источники` with
// their `#` prefixes, while Claude Code renders them. A client that prints
// headings literally gets bold lines (bare titles for plain text); every other
// client keeps Markdown headings. Rust twin:
// rust/tests/unit/agentic-coding/issue_1668_markdown_headings.rs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { flattenHeadings, printsLiteralHeadings } from '../../../../js/server/markdown-headings.mjs';
import { composeFinalAnswer } from '../../../../js/server/request-context.mjs';

const ANSWER = '## Как какать\n\n1. Шаг\n\n```sh\n# comment\n## not a heading\n```\n\n### Источники\n## C#\n## Done ##\n';
const BOLD = '**Как какать**\n\n1. Шаг\n\n```sh\n# comment\n## not a heading\n```\n\n**Источники**\n**C#**\n**Done**\n';
const CODEX = [
  { role: 'developer', content: 'You are Codex.' },
  { role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>/w</cwd>\n</environment_context>' }] },
  { role: 'user', content: 'как какать' },
];

test('headings become bold lines and code stays verbatim', () => {
  assert.equal(flattenHeadings(ANSWER, true), BOLD);
  assert.equal(flattenHeadings('### Источники\r\n- link', false), 'Источники\r\n- link');
  const untouched = '#hashtag\n    ## indented code\n####### seven\n## \n';
  assert.equal(flattenHeadings(untouched, true), untouched);
});

test('codex framing marks a literal-heading client', () => {
  assert.equal(printsLiteralHeadings(CODEX, ['codex']), true);
  assert.equal(printsLiteralHeadings(CODEX, []), false);
  assert.equal(printsLiteralHeadings([{ role: 'user', content: '<system-reminder>x</system-reminder>\nкак какать' }], ['codex']), false);
});

test('a codex answer falls back to bold headings; claude keeps Markdown headings', () => {
  assert.equal(composeFinalAnswer(CODEX, ANSWER, []).answer, BOLD);
  assert.equal(composeFinalAnswer([{ role: 'user', content: 'как какать' }], ANSWER, []).answer, ANSWER);
});

test('plain text drops heading markup from every answer, not only how-to guides', () => {
  const plain = [{ role: 'system', content: 'Reply in plain text.' }, { role: 'user', content: 'Составь план поездки' }];
  const PLAIN = 'Как какать\n\n1. Шаг\n\n```sh\n# comment\n## not a heading\n```\n\nИсточники\nC#\nDone\n';
  assert.equal(composeFinalAnswer(plain, ANSWER, []).answer, PLAIN);
});
