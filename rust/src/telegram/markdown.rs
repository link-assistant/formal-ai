//! Markdown → Telegram HTML (issues #709, #1677 §8).
//!
//! Telegram's HTML parse mode supports `b`, `i`, `u`, `s`, `tg-spoiler`, `a`,
//! `code`, `pre` (with `language-*`) and `blockquote [expandable]`. Everything
//! else is mapped to the closest supported form on a best-effort basis:
//! headings become bold lines, bullet lists use `•`, tables become aligned
//! `<pre>` blocks, and quotes longer than [`EXPANDABLE_QUOTE_LINES`] lines are
//! expandable. Every character outside a recognised construct is escaped.
//! `js/server/telegram.mjs` mirrors this file line for line.

/// Quotes with more lines than this render as `<blockquote expandable>`.
pub const EXPANDABLE_QUOTE_LINES: usize = 4;

#[must_use]
pub fn telegram_html_from_markdown(markdown: &str) -> String {
    let mut rendered = String::new();
    let mut in_code_block = false;
    let mut quote: Vec<&str> = Vec::new();
    let mut table: Vec<&str> = Vec::new();

    for line in markdown.lines() {
        let trimmed = line.trim_start();
        if !in_code_block {
            if let Some(rest) = trimmed.strip_prefix('>') {
                flush_table(&mut rendered, &mut table);
                quote.push(rest.strip_prefix(' ').unwrap_or(rest));
                continue;
            }
            flush_quote(&mut rendered, &mut quote);
            if is_table_row(trimmed) {
                table.push(trimmed);
                continue;
            }
            flush_table(&mut rendered, &mut table);
        }
        if let Some(language) = trimmed.strip_prefix("```") {
            if in_code_block {
                rendered.push_str("</code></pre>\n");
                in_code_block = false;
            } else {
                rendered.push_str(&open_pre_code_tag(language.trim()));
                in_code_block = true;
            }
            continue;
        }

        if in_code_block {
            rendered.push_str(&html_escape(line));
            rendered.push('\n');
            continue;
        }

        if let Some(heading) = heading_text(trimmed) {
            rendered.push_str("<b>");
            rendered.push_str(&telegram_inline_html(heading));
            rendered.push_str("</b>\n");
        } else if let Some((indent, item)) = bullet_item(line) {
            rendered.push_str(indent);
            rendered.push_str("• ");
            rendered.push_str(&telegram_inline_html(item));
            rendered.push('\n');
        } else {
            rendered.push_str(&telegram_inline_html(line));
            rendered.push('\n');
        }
    }
    flush_quote(&mut rendered, &mut quote);
    flush_table(&mut rendered, &mut table);

    if in_code_block {
        rendered.push_str("</code></pre>\n");
    }

    rendered.trim_end().to_owned()
}

fn flush_quote(rendered: &mut String, quote: &mut Vec<&str>) {
    if quote.is_empty() {
        return;
    }
    rendered.push_str(if quote.len() > EXPANDABLE_QUOTE_LINES {
        "<blockquote expandable>"
    } else {
        "<blockquote>"
    });
    let body: Vec<String> = quote
        .iter()
        .map(|line| telegram_inline_html(line))
        .collect();
    rendered.push_str(&body.join("\n"));
    rendered.push_str("</blockquote>\n");
    quote.clear();
}

fn is_table_row(trimmed: &str) -> bool {
    trimmed.len() > 1 && trimmed.starts_with('|') && trimmed.trim_end().ends_with('|')
}

fn table_cells(row: &str) -> Vec<String> {
    let inner = row.trim();
    let inner = &inner[1..inner.len() - 1];
    inner
        .split('|')
        .map(|cell| cell.trim().to_owned())
        .collect()
}

fn is_separator_row(cells: &[String]) -> bool {
    cells.iter().all(|cell| {
        !cell.is_empty()
            && cell
                .chars()
                .all(|character| matches!(character, '-' | ':' | ' '))
    })
}

fn flush_table(rendered: &mut String, table: &mut Vec<&str>) {
    if table.is_empty() {
        return;
    }
    if table.len() < 2 {
        // A single `|…|` line is not a table; keep it as text.
        for row in table.iter() {
            rendered.push_str(&telegram_inline_html(row));
            rendered.push('\n');
        }
        table.clear();
        return;
    }
    let rows: Vec<Vec<String>> = table
        .iter()
        .map(|row| table_cells(row))
        .filter(|cells| !is_separator_row(cells))
        .collect();
    let columns = rows.iter().map(Vec::len).max().unwrap_or(0);
    let mut widths = vec![0; columns];
    for row in &rows {
        for (index, cell) in row.iter().enumerate() {
            widths[index] = widths[index].max(cell.chars().count());
        }
    }
    rendered.push_str("<pre>");
    let lines: Vec<String> = rows
        .iter()
        .map(|row| {
            let cells: Vec<String> = (0..columns)
                .map(|index| {
                    let cell = row.get(index).map_or("", String::as_str);
                    let padding = widths[index] - cell.chars().count();
                    format!("{cell}{}", " ".repeat(padding))
                })
                .collect();
            html_escape(cells.join(" | ").trim_end())
        })
        .collect();
    rendered.push_str(&lines.join("\n"));
    rendered.push_str("</pre>\n");
    table.clear();
}

fn heading_text(trimmed: &str) -> Option<&str> {
    let hashes = trimmed
        .chars()
        .take_while(|character| *character == '#')
        .count();
    if !(1..=6).contains(&hashes) {
        return None;
    }
    let rest = &trimmed[hashes..];
    rest.strip_prefix(' ')
        .map(|text| text.trim().trim_end_matches('#').trim_end())
}

fn bullet_item(line: &str) -> Option<(&str, &str)> {
    let indent_length = line.len() - line.trim_start().len();
    let rest = &line[indent_length..];
    let item = rest
        .strip_prefix("- ")
        .or_else(|| rest.strip_prefix("* "))
        .or_else(|| rest.strip_prefix("+ "))?;
    Some((&line[..indent_length], item))
}

fn is_word_character(character: Option<char>) -> bool {
    character.is_some_and(char::is_alphanumeric)
}

/// Find the closing delimiter for a single-character emphasis marker.
fn emphasis_end(inner: &str, marker: char) -> Option<usize> {
    let first = inner.chars().next()?;
    if first.is_whitespace() || first == marker {
        return None;
    }
    let mut previous = first;
    for (index, character) in inner.char_indices().skip(1) {
        if character == marker && !previous.is_whitespace() {
            let after = inner[index + character.len_utf8()..].chars().next();
            if !is_word_character(after) {
                return Some(index);
            }
        }
        previous = character;
    }
    None
}

/// Render Telegram's supported inline Markdown subset while escaping every
/// character that is not part of a recognized construct. Search source cards
/// use links, bold titles, and machine-readable code spans.
fn telegram_inline_html(markdown: &str) -> String {
    let mut rendered = String::new();
    let mut rest = markdown;
    let mut previous: Option<char> = None;
    while !rest.is_empty() {
        let mut matched = false;
        for (delimiter, tag) in [("**", "b"), ("__", "u"), ("~~", "s"), ("||", "tg-spoiler")] {
            if let Some(inner) = rest.strip_prefix(delimiter)
                && let Some(end) = inner.find(delimiter)
                && end > 0
            {
                rendered.push_str(&format!("<{tag}>"));
                rendered.push_str(&telegram_inline_html(&inner[..end]));
                rendered.push_str(&format!("</{tag}>"));
                rest = &inner[end + delimiter.len()..];
                previous = delimiter.chars().last();
                matched = true;
                break;
            }
        }
        if matched {
            continue;
        }
        if let Some(inner) = rest.strip_prefix('`')
            && let Some(end) = inner.find('`')
        {
            rendered.push_str("<code>");
            rendered.push_str(&html_escape(&inner[..end]));
            rendered.push_str("</code>");
            rest = &inner[end + 1..];
            previous = Some('`');
            continue;
        }
        if let Some(label) = rest.strip_prefix('[')
            && let Some(label_end) = label.find("](")
        {
            let after_label = &label[label_end + 2..];
            if let Some(url_end) = after_label.find(')') {
                let url = &after_label[..url_end];
                if url.starts_with("https://") || url.starts_with("http://") {
                    rendered.push_str("<a href=\"");
                    rendered.push_str(&html_escape(url));
                    rendered.push_str("\">");
                    rendered.push_str(&html_escape(&label[..label_end]));
                    rendered.push_str("</a>");
                    rest = &after_label[url_end + 1..];
                    previous = Some(')');
                    continue;
                }
            }
        }
        for marker in ['*', '_'] {
            if !is_word_character(previous)
                && let Some(inner) = rest.strip_prefix(marker)
                && let Some(end) = emphasis_end(inner, marker)
            {
                rendered.push_str("<i>");
                rendered.push_str(&telegram_inline_html(&inner[..end]));
                rendered.push_str("</i>");
                rest = &inner[end + 1..];
                previous = Some(marker);
                matched = true;
                break;
            }
        }
        if matched {
            continue;
        }
        let character = rest.chars().next().expect("non-empty inline text");
        rendered.push_str(&html_escape(&character.to_string()));
        rest = &rest[character.len_utf8()..];
        previous = Some(character);
    }
    rendered
}

fn open_pre_code_tag(language: &str) -> String {
    language_class(language).map_or_else(
        || String::from("<pre><code>"),
        |class| format!("<pre><code class=\"{class}\">"),
    )
}

fn language_class(language: &str) -> Option<String> {
    if language.is_empty()
        || !language
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
    {
        return None;
    }

    Some(format!("language-{language}"))
}

pub(super) fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Plain-text form of Telegram HTML, used when Telegram rejects the markup
/// (`can't parse entities`) or `render.parse_mode` is `plain`. Tags are
/// dropped (links keep their URL) and entities are decoded.
#[must_use]
pub fn telegram_plain_from_html(html: &str) -> String {
    let mut plain = String::with_capacity(html.len());
    let mut rest = html;
    let mut pending_href: Vec<Option<String>> = Vec::new();
    while let Some(open) = rest.find('<') {
        plain.push_str(&rest[..open]);
        let Some(close) = rest[open..].find('>') else {
            plain.push_str(&rest[open..]);
            rest = "";
            break;
        };
        let tag = &rest[open + 1..open + close];
        if let Some(name) = tag.strip_prefix('/') {
            if name.trim() == "a"
                && let Some(Some(href)) = pending_href.pop()
            {
                plain.push_str(&format!(" ({href})"));
            }
        } else if tag.split_whitespace().next() == Some("a") {
            let href = tag
                .split_once("href=\"")
                .and_then(|(_, after)| after.split_once('"'))
                .map(|(href, _)| href.to_owned());
            pending_href.push(href);
        }
        rest = &rest[open + close + 1..];
    }
    plain.push_str(rest);
    plain
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
}

/// Tags that may span a split point.
fn tag_name(tag: &str) -> &str {
    tag.split(|character: char| character.is_whitespace())
        .next()
        .unwrap_or_default()
}

/// Close tags still open at the end of each part and reopen them at the start
/// of the next one, so fenced code (`<pre><code class=…>`), quotes and inline
/// formatting stay valid HTML in every message of a split reply.
#[must_use]
pub fn balance_telegram_html_parts(parts: Vec<String>) -> Vec<String> {
    let mut balanced = Vec::with_capacity(parts.len());
    let mut carried: Vec<String> = Vec::new();
    for part in parts {
        let mut text: String = carried.concat();
        text.push_str(&part);
        let mut stack: Vec<String> = Vec::new();
        let mut rest = text.as_str();
        while let Some(open) = rest.find('<') {
            let Some(close) = rest[open..].find('>') else {
                break;
            };
            let tag = &rest[open + 1..open + close];
            if let Some(name) = tag.strip_prefix('/') {
                if let Some(position) = stack
                    .iter()
                    .rposition(|opened| tag_name(&opened[1..opened.len() - 1]) == name.trim())
                {
                    stack.truncate(position);
                }
            } else {
                stack.push(format!("<{tag}>"));
            }
            rest = &rest[open + close + 1..];
        }
        for opened in stack.iter().rev() {
            text.push_str(&format!("</{}>", tag_name(&opened[1..opened.len() - 1])));
        }
        carried = stack;
        balanced.push(text);
    }
    balanced
}
