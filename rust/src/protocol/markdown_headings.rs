//! Markdown headings for clients that print them literally (issue #1668).
//!
//! Claude Code renders an ATX heading (`## Steps`) as a bold line. The codex
//! TUI (observed on 0.166.0) prints the same line with its `##` prefix, so a
//! how-to answer opens with `## Как …` and closes with `### Источники`. A
//! heading is kept for clients that render it; for a client that does not, it
//! falls back to a bold line, or to plain text when the request asked for plain
//! text, so the structure survives without the stray markup.
//!
//! The client is recognised by the framing it injects (`<environment_context>`
//! for codex, from `data/seed/caller-context.lino`); the list of clients that
//! print headings literally is `literalHeadingClients` in
//! `data/meta/request-context.json`. Fenced code blocks are copied unchanged.
//! Mirrored by `js/server/markdown-headings.mjs`.

use super::ChatMessage;
use crate::seed::caller_context_vocabulary;

/// The Markdown code fence; the lines between two fences are copied as is.
const CODE_FENCE: &str = "```";

/// Whether a request comes from a client that prints Markdown headings
/// literally: one of its messages carries a block injected by one of
/// `clients`.
#[must_use]
pub fn prints_literal_headings(messages: &[ChatMessage], clients: &[&str]) -> bool {
    let markers: Vec<String> = caller_context_vocabulary()
        .injected_blocks
        .iter()
        .filter(|block| {
            block
                .clients
                .iter()
                .any(|client| clients.contains(&client.as_str()))
        })
        .map(|block| block.open())
        .collect();
    !markers.is_empty()
        && messages.iter().any(|message| {
            let text = message.content.plain_text();
            markers.iter().any(|marker| text.contains(marker.as_str()))
        })
}

/// Rewrite every ATX heading line of `text` as a bold line (`bold`) or as its
/// bare title, leaving fenced code blocks unchanged.
#[must_use]
pub fn flatten_headings(text: &str, bold: bool) -> String {
    let mut in_fence = false;
    text.split_inclusive('\n')
        .map(|line| {
            if line.trim_start().starts_with(CODE_FENCE) {
                in_fence = !in_fence;
                return line.to_owned();
            }
            if in_fence {
                return line.to_owned();
            }
            heading_title(line).map_or_else(
                || line.to_owned(),
                |(title, ending)| {
                    if bold {
                        format!("**{title}**{ending}")
                    } else {
                        format!("{title}{ending}")
                    }
                },
            )
        })
        .collect()
}

/// The title and line ending of an ATX heading line (`## Title\n`), if `line`
/// is one: up to three spaces of indent, one to six `#`, then a space.
fn heading_title(line: &str) -> Option<(&str, &str)> {
    let body = line.trim_end_matches(['\n', '\r']);
    let ending = &line[body.len()..];
    let indent = body.len() - body.trim_start_matches(' ').len();
    if indent > 3 {
        return None;
    }
    let marked = &body[indent..];
    let level = marked.len() - marked.trim_start_matches('#').len();
    if !(1..=6).contains(&level) {
        return None;
    }
    let rest = &marked[level..];
    if !rest.starts_with([' ', '\t']) {
        return None;
    }
    // A closing sequence (`## Title ##`) is part of the markup, not the title;
    // a `#` ending a word (`## C#`) is.
    let title = rest.trim();
    let unclosed = title.trim_end_matches('#');
    let title = if unclosed.is_empty() || unclosed.ends_with([' ', '\t']) {
        unclosed.trim_end()
    } else {
        title
    };
    (!title.is_empty()).then_some((title, ending))
}
