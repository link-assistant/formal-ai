use super::*;

use std::collections::BTreeSet;

use crate::engine::normalize_prompt;

/// The normalized words of every bare surface of `roles`.
fn surface_words(roles: &[&str]) -> BTreeSet<String> {
    roles
        .iter()
        .flat_map(|role| bare_surfaces(role))
        .flat_map(|surface| {
            normalize_prompt(&surface)
                .split_ascii_whitespace()
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Whether every word of `text` is a surface word of `roles`.
fn covered_words(text: &str, roles: &[&str]) -> bool {
    let allowed = surface_words(roles);
    tokens(text)
        .iter()
        .all(|token| allowed.contains(&normalize_prompt(token.text)))
}

/// The end of the leading request verb, or `None`.
fn action_end(text: &str) -> Option<usize> {
    let text_tokens = tokens(text);
    let end = first_action_cue_end(&text_tokens)?;
    if first_action_cue_start(&text_tokens) != Some(0) {
        return None;
    }
    let action = normalize_prompt(&text[..end]);
    ["coding_request_verb", "coding_member_add_action"]
        .iter()
        .any(|role| {
            bare_surfaces(role)
                .iter()
                .any(|surface| normalize_prompt(surface) == action)
        })
        .then_some(end)
}

/// Whether `character` is trailing sentence punctuation or whitespace.
fn sentence_tail(character: char) -> bool {
    character.is_whitespace() || matches!(character, '.' | '!' | '?' | ';')
}

/// The returned `left op right` over both `parameters`, and the words after it.
fn returned(text: &str, parameters: &[String]) -> Option<String> {
    let text_tokens = tokens(text);
    let action = text_tokens.iter().find(|token| {
        bare_surfaces("coding_return_action")
            .iter()
            .any(|surface| normalize_prompt(surface) == normalize_prompt(token.text))
    })?;
    if !covered_words(&text[..action.start], &["request_function_word"]) {
        return None;
    }
    let pattern = regex::Regex::new(
        r"^\s*([A-Za-z_$][\w$]*)\s*([+*/%-])\s*([A-Za-z_$][\w$]*)(?:\s+(.+?))?\s*$",
    )
    .ok()?;
    let expression = pattern.captures(&text[action.end..])?;
    if !parameters
        .iter()
        .any(|parameter| parameter == &expression[1])
        || !parameters
            .iter()
            .any(|parameter| parameter == &expression[3])
    {
        return None;
    }
    Some(
        expression
            .get(4)
            .map_or_else(String::new, |tail| tail.as_str().to_owned()),
    )
}

/// A finite declaration frame consumes source operands before literal routing.
/// The module is named last ("Add a function f(a, b) that returns a - b to
/// m.mjs.") or first, after a declared file noun ("Create a JavaScript file
/// m.mjs that exports a function f(a, b) returning a + b.", G133). Every other
/// word is a seeded function word, the request verb, the code object, the
/// export relation or the module's own language name. Mirrors
/// `closedArithmeticDeclaration`.
pub(in super::super) fn closed_arithmetic_declaration(request: &str) -> bool {
    if !request.is_ascii() || crate::normal_markov::quote_fault(request).is_some() {
        return false;
    }
    let Some(declaration) = module_function_request(request) else {
        return false;
    };
    if declaration.test.is_some()
        || declaration.command.is_some()
        || declaration.parameters.len() != 2
        || declaration.parameters[0] == declaration.parameters[1]
    {
        return false;
    }
    let path_tokens = unquoted_path_tokens(request)
        .into_iter()
        .filter(|token| looks_like_file_path(clean_path_token(token.text)))
        .collect::<Vec<_>>();
    if path_tokens.len() != 1 || clean_path_token(path_tokens[0].text) != declaration.module {
        return false;
    }
    let Some(relative_start) = request[path_tokens[0].start..].find(&declaration.module) else {
        return false;
    };
    let path_start = path_tokens[0].start + relative_start;
    let path_end = path_start + declaration.module.len();
    let Some(relative_opening) = request[declaration.at..].find('(') else {
        return false;
    };
    let opening = declaration.at + relative_opening;
    let Some(relative_closing) = request[opening..].find(')') else {
        return false;
    };
    let closing = opening + relative_closing;
    let lexicon = crate::seed::lexicon();
    if closing < path_start {
        if !request[path_end..].chars().all(sentence_tail) {
            return false;
        }
        let prefix = &request[..declaration.at];
        let Some(end) = action_end(prefix) else {
            return false;
        };
        if !lexicon.mentions_role("coding_request_object", prefix)
            || !covered_words(
                &prefix[end..],
                &["request_function_word", "coding_request_object"],
            )
        {
            return false;
        }
        let Some(destination) =
            returned(&request[closing + 1..path_start], &declaration.parameters)
        else {
            return false;
        };
        return ["file_edit_target_cue", "file_write_destination_cue"]
            .iter()
            .flat_map(|role| bare_surfaces(role))
            .any(|surface| normalize_prompt(&surface) == normalize_prompt(&destination));
    }
    if path_end > declaration.at {
        return false;
    }
    let head = &request[..path_start];
    let link = &request[path_end..declaration.at];
    let Some(end) = action_end(head) else {
        return false;
    };
    let head_tokens = tokens(&head[end..]);
    let Some((noun, qualifiers)) = head_tokens.split_last() else {
        return false;
    };
    let mut head_words = surface_words(&["request_function_word"]);
    if let Some(language) = crate::coding::program_language_by_slug(&declaration.language) {
        head_words.extend(
            normalize_prompt(language.name)
                .split_ascii_whitespace()
                .map(str::to_owned),
        );
    }
    if !surface_words(&["file_declared_noun"]).contains(&normalize_prompt(noun.text))
        || !qualifiers
            .iter()
            .all(|token| head_words.contains(&normalize_prompt(token.text)))
        || !lexicon.mentions_role("coding_request_object", link)
        || !covered_words(
            link,
            &[
                "request_function_word",
                "module_export_question",
                "coding_request_object",
            ],
        )
    {
        return false;
    }
    returned(
        request[closing + 1..].trim_end_matches(sentence_tail),
        &declaration.parameters,
    )
    .as_deref()
        == Some("")
}
