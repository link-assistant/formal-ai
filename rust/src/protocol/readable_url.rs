//! Human-readable URLs for display (issue #1668).
//!
//! Sources such as wikiHow and Wikipedia hand back percent-encoded article
//! URLs (`https://ru.wikihow.com/%D1%85%D0%BE...`). Printed verbatim, they are
//! unreadable to the person the answer is for. Browsers already show the
//! decoded IRI form (`https://ru.wikihow.com/хорошо-покакать`) and accept it
//! back, so display text uses that form.
//!
//! Only percent-escapes that spell a complete, valid non-ASCII UTF-8 sequence
//! are decoded. ASCII escapes such as `%20`, `%28` or `%2F` stay encoded,
//! because decoding them would change where the URL ends or what it points at.
//! Text inside fenced code blocks and inline code spans is left untouched, so
//! file contents and commands are reproduced byte for byte.

/// The host whose licence deeds lose their trailing slash.
const LICENCE_HOST: &str = "creativecommons.org/";
/// The Markdown code fence; the lines between two fences are copied as is.
const CODE_FENCE: &str = "```";

/// Decode the non-ASCII UTF-8 percent-escapes of one URL for display.
#[must_use]
pub fn readable_url(url: &str) -> String {
    let bytes = url.as_bytes();
    let mut out = String::with_capacity(url.len());
    let mut index = 0;
    while index < bytes.len() {
        let run_start = index;
        let mut decoded = Vec::new();
        while index + 2 < bytes.len()
            && bytes[index] == b'%'
            && let Some(byte) = hex_byte(bytes[index + 1], bytes[index + 2])
            && byte >= 0x80
        {
            decoded.push(byte);
            index += 3;
        }
        if decoded.is_empty() {
            let character = url[index..].chars().next().unwrap_or_default();
            out.push(character);
            index += character.len_utf8().max(1);
            continue;
        }
        match std::str::from_utf8(&decoded) {
            Ok(text) if text.chars().all(|character| !character.is_control()) => {
                out.push_str(text);
            }
            _ => out.push_str(&url[run_start..index]),
        }
    }
    out
}

/// Rewrite every `http(s)://` URL in prose to its readable form.
///
/// Fenced code blocks (```` ``` ````) and inline code spans (`` ` ``) are
/// copied unchanged.
#[must_use]
pub fn readable_urls(text: &str) -> String {
    if !text.contains('%') && !text.contains(LICENCE_HOST) {
        return text.to_owned();
    }
    let mut out = String::with_capacity(text.len());
    let mut in_fence = false;
    for line in text.split_inclusive('\n') {
        if line.trim_start().starts_with(CODE_FENCE) {
            in_fence = !in_fence;
            out.push_str(line);
            continue;
        }
        if in_fence {
            out.push_str(line);
            continue;
        }
        for (index, segment) in line.split('`').enumerate() {
            if index > 0 {
                out.push('`');
            }
            if index % 2 == 1 {
                out.push_str(segment);
            } else {
                out.push_str(&readable_urls_in_prose(segment));
            }
        }
    }
    out
}

fn readable_urls_in_prose(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = find_url_start(rest) {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let end = tail
            .find(|character: char| {
                character.is_whitespace() || matches!(character, '"' | '<' | '>' | '`')
            })
            .unwrap_or(tail.len());
        out.push_str(&canonical_licence_url(readable_url(&tail[..end])));
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// Creative Commons licence deeds are cited without their trailing slash
/// (`https://creativecommons.org/licenses/by-nc-sa/3.0`), the form the issue
/// asks for; both forms open the same deed.
fn canonical_licence_url(url: String) -> String {
    // Prose punctuation that closes the sentence or a `(…)`/`[…](…)` wrapper.
    let core = url.trim_end_matches([')', ']', '.', ',', ';', ':', '!', '?', '»']);
    let path = core
        .strip_prefix("https://creativecommons.org/")
        .or_else(|| core.strip_prefix("http://creativecommons.org/"));
    let deed = path
        .and_then(|path| path.strip_suffix('/'))
        .is_some_and(|path| {
            let parts: Vec<_> = path.split('/').collect();
            parts.len() == 3
                && matches!(parts[0], "licenses" | "publicdomain")
                && parts[2]
                    .chars()
                    .all(|character| character.is_ascii_digit() || character == '.')
        });
    if deed {
        format!("{}{}", &core[..core.len() - 1], &url[core.len()..])
    } else {
        url
    }
}

fn find_url_start(text: &str) -> Option<usize> {
    match (text.find("https://"), text.find("http://")) {
        (Some(left), Some(right)) => Some(left.min(right)),
        (left, right) => left.or(right),
    }
}

fn hex_byte(high: u8, low: u8) -> Option<u8> {
    let digit = |value: u8| (value as char).to_digit(16);
    Some((digit(high)? * 16 + digit(low)?) as u8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_non_ascii_path_segments() {
        assert_eq!(
            readable_url(
                "https://ru.wikihow.com/%D1%85%D0%BE%D1%80%D0%BE%D1%88%D0%BE-%D0%BF%D0%BE%D0%BA%D0%B0%D0%BA%D0%B0%D1%82%D1%8C"
            ),
            "https://ru.wikihow.com/хорошо-покакать"
        );
    }

    #[test]
    fn keeps_ascii_escapes_and_invalid_sequences() {
        assert_eq!(
            readable_url("https://x.org/a%20b%28c%29%2F?q=%D0"),
            "https://x.org/a%20b%28c%29%2F?q=%D0"
        );
        assert_eq!(readable_url("https://x.org/%FF%FE"), "https://x.org/%FF%FE");
    }

    #[test]
    fn cites_creative_commons_deeds_without_the_trailing_slash() {
        assert_eq!(
            readable_urls("(CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0/)"),
            "(CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0)"
        );
        assert_eq!(
            readable_urls("https://creativecommons.org/about/"),
            "https://creativecommons.org/about/"
        );
    }

    #[test]
    fn rewrites_prose_but_not_code() {
        let text = "See https://ru.wikipedia.org/wiki/%D0%9E%D1%82 and [x](https://ru.wikipedia.org/wiki/%D0%9E%D1%82).\n`https://a.org/%D0%9E`\n```\nhttps://a.org/%D0%9E\n```\n";
        assert_eq!(
            readable_urls(text),
            "See https://ru.wikipedia.org/wiki/От and [x](https://ru.wikipedia.org/wiki/От).\n`https://a.org/%D0%9E`\n```\nhttps://a.org/%D0%9E\n```\n"
        );
    }
}
