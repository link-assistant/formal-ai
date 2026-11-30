//! Issue #1668: the codex TUI prints `## Как какать` and `### Источники` with
//! their `#` prefixes, while Claude Code renders the same headings. A client
//! that prints headings literally gets bold lines (or bare titles for plain
//! text); every other client keeps Markdown headings. The JS twin is
//! `rust/tests/web/issue-1668/markdown-headings.test.mjs`.

use formal_ai::ChatMessage;
use formal_ai::protocol::markdown_headings::{flatten_headings, prints_literal_headings};

const ANSWER: &str = "## Как какать\n\n1. Шаг\n\n```sh\n# comment\n## not a heading\n```\n\n### Источники\n## C#\n## Done ##\n";

#[test]
fn headings_become_bold_lines_and_code_stays_verbatim() {
    assert_eq!(
        flatten_headings(ANSWER, true),
        "**Как какать**\n\n1. Шаг\n\n```sh\n# comment\n## not a heading\n```\n\n**Источники**\n**C#**\n**Done**\n"
    );
}

#[test]
fn plain_text_drops_the_heading_markup() {
    assert_eq!(
        flatten_headings("### Источники\r\n- link", false),
        "Источники\r\n- link"
    );
}

#[test]
fn only_atx_headings_are_rewritten() {
    let text = "#hashtag\n    ## indented code\n####### seven\n## \n";
    assert_eq!(flatten_headings(text, true), text);
}

#[test]
fn codex_framing_marks_a_literal_heading_client() {
    let codex = [
        ChatMessage::user("<environment_context>\n  <cwd>/w</cwd>\n</environment_context>"),
        ChatMessage::user("как какать"),
    ];
    assert!(prints_literal_headings(&codex, &["codex"]));
    assert!(!prints_literal_headings(&codex, &[]));
    let claude = [ChatMessage::user(
        "<system-reminder>context</system-reminder>\nкак какать",
    )];
    assert!(!prints_literal_headings(&claude, &["codex"]));
}
