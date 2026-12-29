//! Questions about one named source file that its read answers without
//! printing the whole file (issue #1668): the function a name declares, the
//! functions the file declares, and how many times a name occurs in it.
//!
//! Before, "Show the function `url_fits` from `form.rs`" was taken for a
//! program to write, "List the functions defined in `form.rs`" for a web
//! search, and "How many times does `form_url` appear in `form.rs`?" got no
//! answer. Each question is a seeded meaning (`source-declaration-show`,
//! `source-declarations-list`, `source-occurrence-count`) in
//! `data/seed/meanings-file-edit.lino`. Mirrors
//! `js/agentic/file_read/source_query.mjs`.

use super::{clean_file_token, looks_like_local_file_path};
use crate::agentic_coding::line_removal::{declaration_span, function_declarations};
use crate::agentic_coding::wording::agentic_message;
use crate::seed;

/// What a source question asks about the file it reads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::agentic_coding) enum SourceQuery {
    /// The declaration of the named function, with the comments above it.
    Declaration(String),
    /// The names the file declares as functions.
    Declarations,
    /// How many times the name (whole words) or the quoted text occurs.
    Occurrences(String),
}

const SHOW_CUE: &str = "source-declaration-show-cue";
const LIST_CUE: &str = "source-declarations-list-cue";
const COUNT_CUE: &str = "source-occurrence-count-cue";

/// The one file `prompt` names and the question it asks about it, or `None`
/// when no seeded source question is asked or the file is not named once.
pub(super) fn source_query_for(prompt: &str) -> Option<(String, SourceQuery)> {
    let lower = prompt.to_lowercase();
    // Cue offsets found in the lowered text are used in the prompt itself.
    if lower.len() != prompt.len() {
        return None;
    }
    let mut paths: Vec<String> = Vec::new();
    for token in prompt.split_whitespace() {
        let path = clean_file_token(token);
        if looks_like_local_file_path(&path) && !paths.contains(&path) {
            paths.push(path);
        }
    }
    let [path] = paths.as_slice() else {
        return None;
    };
    if cue_span(&lower, LIST_CUE).is_some() {
        return Some((path.clone(), SourceQuery::Declarations));
    }
    let counts = cue_span(&lower, SHOW_CUE).is_none();
    let span = cue_span(&lower, if counts { COUNT_CUE } else { SHOW_CUE })?;
    let quoted = if counts {
        crate::normal_markov::quoted_segments(prompt)
            .into_iter()
            .find(|segment| !segment.is_empty() && clean_file_token(segment) != *path)
    } else {
        None
    };
    let subject = quoted.or_else(|| named_identifier(prompt, path, span))?;
    let query = if counts {
        SourceQuery::Occurrences(subject)
    } else {
        SourceQuery::Declaration(subject)
    };
    Some((path.clone(), query))
}

/// The earliest, then longest, seeded surface of `role` in `lower` that
/// stands as whole words: `(start, end)` byte offsets.
fn cue_span(lower: &str, role: &str) -> Option<(usize, usize)> {
    let alphanumeric_at = |character: Option<char>| {
        character.is_some_and(|character| character.is_alphanumeric() && !spaceless(character))
    };
    seed::lexicon()
        .words_for_role(role)
        .iter()
        .map(|surface| surface.to_lowercase())
        .filter(|surface| !surface.is_empty())
        .flat_map(|surface| {
            lower
                .match_indices(surface.as_str())
                .map(|(start, found)| (start, start + found.len()))
                .collect::<Vec<_>>()
        })
        .filter(|(start, end)| {
            !alphanumeric_at(lower[..*start].chars().next_back())
                && !alphanumeric_at(lower[*end..].chars().next())
        })
        .min_by_key(|(start, end)| (*start, usize::MAX - end))
}

/// Whether `character` belongs to a script written without spaces between
/// words, where a cue needs no word boundary.
fn spaceless(character: char) -> bool {
    ('\u{3040}'..='\u{9fff}').contains(&character)
}

/// The name a question asks about: the first identifier after the cue that is
/// not a seeded function word, else the last one before it, a name spelled as
/// code first. The file path and the cue itself are not names.
fn named_identifier(prompt: &str, path: &str, (start, end): (usize, usize)) -> Option<String> {
    let function_words = seed::lexicon().words_for_role("request_function_word");
    let names = |text: &str| -> Vec<String> {
        text.replace(path, " ")
            .split(|character: char| !character.is_ascii_alphanumeric() && character != '_')
            .filter(|run| {
                run.chars()
                    .next()
                    .is_some_and(|first| first.is_ascii_alphabetic() || first == '_')
            })
            .filter(|run| {
                !function_words
                    .iter()
                    .any(|word| word.eq_ignore_ascii_case(run))
            })
            .map(str::to_owned)
            .collect()
    };
    let after = names(prompt.get(end..)?);
    let before = names(prompt.get(..start)?);
    // A name spelled as code (`form_url`, `parseArgs`) beats a plain word
    // such as the Spanish verb in "cuántas veces aparece form_url en x.rs".
    let code = |name: &&String| {
        name.chars().skip(1).any(|character| {
            character == '_' || character.is_ascii_digit() || character.is_ascii_uppercase()
        })
    };
    after
        .iter()
        .find(code)
        .or_else(|| before.iter().rev().find(code))
        .or_else(|| after.first())
        .or_else(|| before.last())
        .cloned()
}

/// The answer to `query` over `content`, the file at `path` (mirrors
/// `sourceQueryAnswer`).
pub(super) fn source_query_answer(query: &SourceQuery, path: &str, content: &str) -> String {
    let keywords = seed::lexicon().words_for_role("function_declaration_keyword");
    let lines: Vec<&str> = content.split_inclusive('\n').collect();
    match query {
        SourceQuery::Declaration(name) => {
            let headers: Vec<usize> = (0..lines.len())
                .filter(|index| declared(lines[*index], &keywords).contains(&name.as_str()))
                .collect();
            let span = match headers.as_slice() {
                [header] => declaration_span(&lines, *header),
                _ => None,
            };
            span.map_or_else(
                || {
                    agentic_message(
                        "source-declaration-absent",
                        &[("name", name), ("path", path)],
                    )
                },
                |(first, last)| {
                    let text = lines[first..=last].concat();
                    agentic_message(
                        "source-declaration-shown",
                        &[
                            ("name", name),
                            ("path", path),
                            ("first", &(first + 1).to_string()),
                            ("last", &(last + 1).to_string()),
                            ("lines", text.trim_end()),
                        ],
                    )
                },
            )
        }
        SourceQuery::Declarations => {
            let mut names: Vec<&str> = Vec::new();
            for line in lines.iter().copied() {
                for name in declared(line, &keywords) {
                    if !names.contains(&name) {
                        names.push(name);
                    }
                }
            }
            if names.is_empty() {
                return agentic_message("source-declarations-absent", &[("path", path)]);
            }
            let listed = names
                .iter()
                .map(|name| format!("- `{name}`"))
                .collect::<Vec<_>>()
                .join("\n");
            agentic_message(
                "source-declarations-listed",
                &[
                    ("path", path),
                    ("count", &names.len().to_string()),
                    ("names", &listed),
                ],
            )
        }
        SourceQuery::Occurrences(needle) => agentic_message(
            "source-occurrences-counted",
            &[
                ("name", needle),
                ("path", path),
                ("count", &occurrences(content, needle).to_string()),
            ],
        ),
    }
}

/// The names `line` declares as functions; a comment line declares none.
fn declared<'line>(line: &'line str, keywords: &[String]) -> Vec<&'line str> {
    let code = line.trim_start();
    if ["//", "#", "*", "/*"]
        .iter()
        .any(|lead| code.starts_with(lead))
    {
        return Vec::new();
    }
    function_declarations(line, keywords)
}

/// How many times `needle` occurs in `content`: as a whole word when it is an
/// identifier, so `form_url` does not count inside `form_urls`.
fn occurrences(content: &str, needle: &str) -> usize {
    let word = |character: Option<char>| {
        character.is_some_and(|character| character.is_ascii_alphanumeric() || character == '_')
    };
    let identifier = needle
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '_');
    content
        .match_indices(needle)
        .filter(|(at, _)| {
            !identifier
                || (!word(content[..*at].chars().next_back())
                    && !word(content[at + needle.len()..].chars().next()))
        })
        .count()
}
