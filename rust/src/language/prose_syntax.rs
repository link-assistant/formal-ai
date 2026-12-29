//! Remove quotations and code spans before counting prose.

use alloc::string::String;
use alloc::vec::Vec;

/// An opening quotation mark and the marks that close it.
const QUOTATIONS: &[(char, &str)] = &[
    ('"', "\""),
    ('\u{201C}', "\u{201D}"),
    ('\u{00AB}', "\u{00BB}"),
    ('\u{201E}', "\u{201C}\u{201D}"),
];

/// Punctuation after which a quotation may open, besides whitespace.
const QUOTATION_OPENERS_AFTER: &str = "([{|";

/// A line without its closed `code` spans. Mirrored by `withoutCodeSpans`.
pub(super) fn without_code_spans(line: &str) -> String {
    let parts: Vec<&str> = line.split('`').collect();
    let last = parts.len() - 1;
    parts
        .iter()
        .enumerate()
        .filter(|(index, _)| index % 2 == 0 || *index == last)
        .map(|(_, part)| *part)
        .collect::<Vec<_>>()
        .join(" ")
}

/// A line without the quotations that open a token and close on the same
/// line. A quote mark inside a token (`alt="Image"`) is markup, not a
/// quotation. Mirrored by `withoutQuotations`.
pub(super) fn without_quotations(line: &str) -> String {
    let characters: Vec<char> = line.chars().collect();
    let mut kept = String::with_capacity(line.len());
    let mut index = 0;
    while index < characters.len() {
        let character = characters[index];
        let opens = index
            .checked_sub(1)
            .map(|previous| characters[previous])
            .is_none_or(|previous| {
                previous.is_whitespace() || QUOTATION_OPENERS_AFTER.contains(previous)
            });
        if opens
            && let Some((_, closers)) = QUOTATIONS.iter().find(|(open, _)| *open == character)
            && let Some(close) = characters[index + 1..]
                .iter()
                .position(|candidate| closers.contains(*candidate))
        {
            kept.push(' ');
            index += close + 2;
            continue;
        }
        kept.push(character);
        index += 1;
    }
    kept
}
