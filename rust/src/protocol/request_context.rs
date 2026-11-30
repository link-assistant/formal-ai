//! Request-local constraints and dialogue facts. JavaScript twin: request-context.mjs.
//! Grammar/prose come from shared data, never from a persistent standing rule.
use std::sync::LazyLock;

use regex::{Regex, RegexBuilder};
use serde_json::Value;

use super::{ChatMessage, chat_prompt_and_history, markdown_headings};
use crate::engine::{SymbolicAnswer, ThinkingStep};
use crate::solver::{ConversationRole, ConversationTurn, UniversalSolver};

static RULES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../embedded/data/meta/request-context.json"
    ))
    .unwrap()
});

/// Whether `messages` come from a client listed in `literalHeadingClients`.
fn literal_headings(messages: &[ChatMessage]) -> bool {
    let clients: Vec<&str> = RULES["literalHeadingClients"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    markdown_headings::prints_literal_headings(messages, &clients)
}

fn pattern(text: &str) -> Regex {
    RegexBuilder::new(text)
        .case_insensitive(true)
        .build()
        .unwrap()
}

fn capture(name: &str, text: &str) -> Option<Vec<String>> {
    RULES[name].as_array()?.iter().find_map(|rule| {
        pattern(rule.as_str()?).captures(text).map(|found| {
            found
                .iter()
                .skip(1)
                .map(|value| value.map_or_else(String::new, |value| value.as_str().to_owned()))
                .collect()
        })
    })
}

fn language(value: &str) -> Option<&'static str> {
    RULES["languages"]
        .as_object()?
        .iter()
        .find_map(|(code, aliases)| {
            aliases
                .as_array()?
                .iter()
                .any(|alias| alias.as_str() == Some(value))
                .then_some(code.as_str())
        })
}

#[derive(Clone)]
struct Constraint {
    role: String,
    index: usize,
    text: String,
    kind: &'static str,
    value: String,
    status: &'static str,
}

pub(super) struct RequestContext {
    prompt: String,
    history: Vec<ConversationTurn>,
    constraints: Vec<Constraint>,
    title_task: bool,
    /// The JSON field a title prompt wraps the title in (`{"title": …}`).
    title_key: Option<String>,
    /// Whether the title prompt asks for a capitalised first letter.
    title_capitalized: bool,
    /// Whether the client prints Markdown headings literally (codex, #1668).
    literal_headings: bool,
}

impl RequestContext {
    pub(super) fn solver(&self, solver: &UniversalSolver) -> UniversalSolver {
        let mut scoped = *solver;
        if let Some(language) = self.language() {
            scoped.config.forced_response_language = Some(language);
        }
        scoped
    }
    pub(super) fn new(messages: &[ChatMessage]) -> Self {
        let (prompt, history) = chat_prompt_and_history(messages);
        let mut constraints = Vec::new();
        let mut title_task = false;
        let mut title_key = None;
        let mut title_capitalized = false;
        for (index, message) in messages.iter().enumerate() {
            let role = message.role.to_lowercase();
            if !["system", "developer"].contains(&role.as_str()) {
                continue;
            }
            let text = message.content.plain_text();
            if role == "system" && pattern(RULES["titleTask"].as_str().unwrap()).is_match(&text) {
                title_task = true;
                // Claude Code names a session as `{"title": …}` (issue #1668):
                // the shape the title prompt asks for is the title answer's
                // shape, not a constraint.
                title_key = pattern(RULES["titleJsonField"].as_str().unwrap())
                    .captures(&text)
                    .and_then(|found| found.get(1))
                    .map(|found| found.as_str().to_owned());
                title_capitalized =
                    pattern(RULES["titleCapitalized"].as_str().unwrap()).is_match(&text);
                continue;
            }
            for text in pattern(RULES["clauseSeparator"].as_str().unwrap()).split(&text) {
                let text = text.trim();
                if text.is_empty()
                    || pattern(RULES["responseGuidance"].as_str().unwrap()).is_match(text)
                {
                    continue;
                }
                // A quoted example or conditional continuation is not a direct instruction.
                if !pattern(RULES["directiveCue"].as_str().unwrap()).is_match(text) {
                    continue;
                }
                if pattern(RULES["briefOutput"].as_str().unwrap()).is_match(text) {
                    constraints.push(Constraint {
                        role: role.clone(),
                        index,
                        text: text.to_owned(),
                        kind: "output",
                        value: RULES["briefOutputKind"].as_str().unwrap().to_owned(),
                        status: "pending",
                    });
                    continue;
                }
                if let Some(found) = capture("lineLimit", text) {
                    let count = RULES["numberWords"][found[1].to_lowercase()]
                        .as_u64()
                        .map_or_else(|| found[1].clone(), |count| count.to_string());
                    constraints.push(Constraint {
                        role: role.clone(),
                        index,
                        text: text.to_owned(),
                        kind: "output",
                        value: format!(
                            "{}|{}|{count}|{}|{}",
                            RULES["lineLimitKind"].as_str().unwrap(),
                            found[0].to_lowercase(),
                            if found[2].is_empty() { "" } else { "code" },
                            if found[3].is_empty() { "" } else { "detail" }
                        ),
                        status: "pending",
                    });
                    continue;
                }
                if pattern(RULES["negated"].as_str().unwrap()).is_match(text)
                    && (pattern(RULES["outputCue"].as_str().unwrap()).is_match(text)
                        || ["language", "format", "labels", "length"]
                            .iter()
                            .any(|kind| capture(kind, text).is_some()))
                {
                    constraints.push(Constraint {
                        role: role.clone(),
                        index,
                        text: text.to_owned(),
                        kind: "output",
                        value: text.to_owned(),
                        status: "pending",
                    });
                    continue;
                }
                let mut recognized = false;
                let mut covered = Vec::new();
                for kind in ["language", "format", "labels", "length"] {
                    let Some(found) = capture(kind, text) else {
                        continue;
                    };
                    for rule in RULES[kind].as_array().unwrap() {
                        if let Some(found) = pattern(rule.as_str().unwrap()).find(text) {
                            covered.push(found.range());
                            break;
                        }
                    }
                    let mut value = found[0].to_lowercase();
                    if kind == "language"
                        && (RULES["formats"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .any(|format| format.as_str() == Some(&value))
                            || (value == "plain" && capture("format", text).is_some()))
                    {
                        continue;
                    }
                    if kind == "labels" {
                        value.push('|');
                        value.push_str(&found[1].to_lowercase());
                    }
                    if kind == "length" {
                        let count = RULES["numberWords"][found[1].to_lowercase()]
                            .as_u64()
                            .map_or_else(|| found[1].clone(), |count| count.to_string());
                        value = format!("{value}|{count}");
                    }
                    if kind == "format" {
                        value = value.split_whitespace().collect::<Vec<_>>().join(" ");
                    }
                    constraints.push(Constraint {
                        role: role.clone(),
                        index,
                        text: text.to_owned(),
                        kind,
                        value,
                        status: "pending",
                    });
                    recognized = true;
                }
                let residue: String = text
                    .char_indices()
                    .map(|(index, character)| {
                        if covered.iter().any(|range| range.contains(&index)) {
                            ' '
                        } else {
                            character
                        }
                    })
                    .collect();
                if (!recognized && pattern(RULES["outputCue"].as_str().unwrap()).is_match(text))
                    || (recognized
                        && !pattern(RULES["ignorableResidue"].as_str().unwrap()).is_match(&residue))
                {
                    constraints.push(Constraint {
                        role: role.clone(),
                        index,
                        text: text.to_owned(),
                        kind: "output",
                        value: text.to_owned(),
                        status: "pending",
                    });
                }
            }
        }
        for index in 0..constraints.len() {
            let winner = (0..constraints.len())
                .filter(|other| constraints[*other].kind == constraints[index].kind)
                .max_by_key(|other| {
                    (
                        constraints[*other].role == "system",
                        constraints[*other].index,
                        *other,
                    )
                })
                .unwrap();
            if winner != index {
                constraints[index].status = "superseded";
            }
        }
        Self {
            prompt,
            history,
            constraints,
            title_task,
            title_key,
            title_capitalized,
            literal_headings: literal_headings(messages),
        }
    }

    fn active(&self, kind: &str) -> Option<&Constraint> {
        self.constraints
            .iter()
            .find(|item| item.kind == kind && item.status != "superseded")
    }

    pub(super) fn language(&self) -> Option<&'static str> {
        self.active("language").and_then(|item| {
            if Some(item.value.as_str()) == RULES["sameLanguage"].as_str() {
                Some(crate::language::detect(&self.prompt).slug())
            } else {
                language(&item.value)
            }
        })
    }

    pub(super) fn preserve_answer_body(&self) -> bool {
        self.title_task
            || self.active("labels").is_some()
            || self.active("length").is_some()
            || self.active("format").is_some_and(|item| {
                ["plainFormat", "plainTextFormat"]
                    .iter()
                    .all(|kind| Some(item.value.as_str()) != RULES[*kind].as_str())
            })
    }

    pub(super) fn answer_text(&self, body: &str) -> String {
        if self
            .active("format")
            .is_some_and(|item| Some(item.value.as_str()) == RULES["supportedFormat"].as_str())
            && let Ok(value) = serde_json::from_str::<Value>(body)
            && let Some(text) = value[RULES["jsonAnswerKey"].as_str().unwrap()].as_str()
        {
            return text.to_owned();
        }
        body.to_owned()
    }

    pub(super) fn answer(&self) -> Option<SymbolicAnswer> {
        if self.title_task && !self.prompt.trim().is_empty() {
            // The session a title names, without the `<session>` wrapper and
            // the naming instructions that follow it (issue #1668).
            let session = pattern(RULES["titleSession"].as_str().unwrap())
                .captures(&self.prompt)
                .and_then(|found| found.get(1))
                .map(|found| found.as_str().trim())
                .filter(|session| !session.is_empty());
            let prompt = session.unwrap_or_else(|| self.prompt.trim());
            let language = crate::language::detect(prompt).slug();
            let title = crate::summarization::generate_chat_title(
                &[crate::summarization::DialogTurn::user(prompt)],
                language,
            );
            let source = if title.is_empty() { prompt } else { &title };
            let limit = RULES["titleMaxCharacters"].as_u64().unwrap() as usize;
            let bounded: String = source
                .trim()
                .lines()
                .next()
                .unwrap_or_default()
                .chars()
                .take(limit)
                .collect();
            let bounded = bounded.trim();
            let mut characters = bounded.chars();
            let named = match characters.next() {
                Some(first) if self.title_capitalized => {
                    first.to_uppercase().chain(characters).collect()
                }
                _ => bounded.to_owned(),
            };
            let text = match &self.title_key {
                Some(key) => Value::Object(serde_json::Map::from_iter([(
                    key.clone(),
                    Value::String(named),
                )]))
                .to_string(),
                None => named,
            };
            return Some(answer(&text, "conversation_title"));
        }
        if let Some(recall) = capture("recall", &self.prompt) {
            for (index, turn) in self.history.iter().enumerate().rev() {
                if turn.role != ConversationRole::User {
                    continue;
                }
                let sentences: Vec<_> = pattern(RULES["factSeparator"].as_str().unwrap())
                    .split(turn.content.trim())
                    .map(str::to_owned)
                    .collect();
                for sentence in sentences.iter().rev() {
                    if let Some(fact) =
                        pattern(RULES["assertion"].as_str().unwrap()).captures(sentence.trim())
                    {
                        if subject(&fact[1]) == subject(&recall[0]) {
                            let mut answer = answer(&fact[2], "dialogue_fact");
                            let detail = format!("user[{index}]:{}={}", &fact[1], &fact[2]);
                            answer.evidence_links.push(format!("request_fact:{detail}"));
                            answer.thinking_steps.push(ThinkingStep::new(
                                0,
                                "request_fact",
                                detail,
                                "high",
                                "request_context",
                            ));
                            return Some(answer);
                        }
                    }
                }
            }
            return Some(answer(
                RULES["missingFact"].as_str().unwrap(),
                "dialogue_fact_missing",
            ));
        }
        let labels: Vec<_> = RULES["binaryLabels"]
            .as_array()
            .unwrap()
            .iter()
            .map(|label| label.as_str().unwrap())
            .collect();
        if self
            .active("labels")
            .is_some_and(|item| item.value == labels.join("|"))
        {
            if let Some(found) =
                pattern(RULES["comparison"].as_str().unwrap()).captures(&self.prompt)
            {
                let comparison = compare_decimals(&found[1], &found[3]);
                let result = match RULES["relations"][found[2].to_lowercase()].as_str()? {
                    "gt" => comparison.is_gt(),
                    "lt" => comparison.is_lt(),
                    _ => comparison.is_eq(),
                };
                let mut answer = answer(labels[usize::from(!result)], "request_comparison");
                let detail = format!(
                    "{}:{}:{}:{result}",
                    &found[1],
                    RULES["relations"][found[2].to_lowercase()].as_str()?,
                    &found[3]
                );
                answer.thinking_steps.push(ThinkingStep::new(
                    0,
                    "request_comparison",
                    detail,
                    "high",
                    "request_context",
                ));
                return Some(answer);
            }
        }
        None
    }

    pub(super) fn compose(mut self, mut answer: SymbolicAnswer) -> SymbolicAnswer {
        // Cited links read as `https://ru.wikihow.com/хорошо-покакать`, not as
        // percent-escapes (issue #1668); code and preserved bodies stay verbatim.
        if !self.preserve_answer_body() {
            answer.answer = crate::protocol::readable_url::readable_urls(&answer.answer);
            // codex prints `## Title` verbatim: fall back to a bold line, or to
            // the bare title when plain text was asked for (issue #1668).
            if self.literal_headings {
                let plain = self.active("format").is_some_and(|item| {
                    Some(item.value.as_str()) == RULES["plainTextFormat"].as_str()
                });
                answer.answer = markdown_headings::flatten_headings(&answer.answer, !plain);
            }
        }
        if self.constraints.is_empty() {
            return answer;
        }
        let mut unmet = Vec::new();
        let target = self.language();
        // Plain text has no Markdown headings, whatever the handler: the one
        // fence-aware rule codex answers use (issue #1668).
        if self
            .active("format")
            .is_some_and(|item| Some(item.value.as_str()) == RULES["plainTextFormat"].as_str())
        {
            answer.answer = markdown_headings::flatten_headings(&answer.answer, false);
        }
        let language_text = answer.answer.clone();
        if self
            .active("format")
            .is_some_and(|item| Some(item.value.as_str()) == RULES["supportedFormat"].as_str())
        {
            let mut object = serde_json::Map::new();
            object.insert(
                RULES["jsonAnswerKey"].as_str().unwrap().to_owned(),
                Value::String(answer.answer),
            );
            answer.answer = Value::Object(object).to_string();
        }
        // A how-to or lookup answer *is* the detail that a client's "unless user
        // asks for detail" clause allows (issue #1668).
        let detail_answer = pattern(RULES["detailRequest"].as_str().unwrap())
            .is_match(&self.prompt)
            || RULES["detailIntents"]
                .as_array()
                .unwrap()
                .iter()
                .any(|intent| intent.as_str() == Some(answer.intent.as_str()));
        for item in &mut self.constraints {
            if item.status == "superseded" {
                continue;
            }
            let satisfied = match item.kind {
                "language" => {
                    (if Some(item.value.as_str()) == RULES["sameLanguage"].as_str() {
                        target.is_some_and(|code| crate::language::from_slug(code).is_some())
                    } else {
                        language(&item.value).is_some()
                    }) && (target != Some("en")
                        || !pattern(r"[\p{Cyrillic}\p{Han}\p{Devanagari}]")
                            .is_match(&language_text))
                        && (target.is_some_and(|code| {
                            crate::language::surface_matches_language(&language_text, code)
                        }) || !pattern(r"\p{L}").is_match(&language_text))
                }
                "output" => {
                    let fields: Vec<_> = item.value.split('|').collect();
                    if Some(item.value.as_str()) == RULES["briefOutputKind"].as_str() {
                        answer.answer.lines().count() as u64
                            <= RULES["briefLimits"]["lines"].as_u64().unwrap()
                            && pattern(RULES["word"].as_str().unwrap())
                                .find_iter(&answer.answer)
                                .count() as u64
                                <= RULES["briefLimits"]["words"].as_u64().unwrap()
                    } else if fields.len() != 5
                        || Some(fields[0]) != RULES["lineLimitKind"].as_str()
                    {
                        false
                    } else {
                        // An explicit code-generation exemption measures prose outside fences.
                        let measured = if fields[3] == "code" {
                            pattern(RULES["fencedCodeBlock"].as_str().unwrap())
                                .replace_all(&answer.answer, "")
                                .into_owned()
                        } else {
                            answer.answer.clone()
                        };
                        let comparison =
                            compare_decimals(&measured.lines().count().to_string(), fields[2]);
                        (fields[4] == "detail" && detail_answer)
                            || if fields[1] == "exactly" {
                                comparison.is_eq()
                            } else if RULES["strictLineModes"]
                                .as_array()
                                .unwrap()
                                .iter()
                                .any(|mode| mode.as_str() == Some(fields[1]))
                            {
                                comparison.is_lt()
                            } else {
                                !comparison.is_gt()
                            }
                    }
                }
                "labels" => item
                    .value
                    .split('|')
                    .any(|label| label == answer.answer.to_lowercase()),
                "length" => {
                    let (mode, count) = item.value.split_once('|').unwrap();
                    let length = pattern(RULES["word"].as_str().unwrap())
                        .find_iter(&answer.answer)
                        .count();
                    let comparison = compare_decimals(&length.to_string(), count);
                    if mode == "exactly" {
                        comparison.is_eq()
                    } else {
                        !comparison.is_gt()
                    }
                }
                "format" => [
                    "supportedFormat",
                    "plainFormat",
                    "plainTextFormat",
                    "markdownFormat",
                ]
                .iter()
                .any(|kind| Some(item.value.as_str()) == RULES[*kind].as_str()),
                _ => false,
            };
            item.status = if satisfied { "applied" } else { "unmet" };
            if !satisfied {
                unmet.push(
                    RULES["refusal"]
                        .as_str()
                        .unwrap()
                        .replace("{kind}", item.kind)
                        .replace("{text}", &item.text),
                );
            }
        }
        if !unmet.is_empty() {
            let json = self
                .active("format")
                .is_some_and(|item| Some(item.value.as_str()) == RULES["supportedFormat"].as_str());
            let refuse = |unmet: &[String]| {
                let text = unmet.join(" ");
                if json {
                    let mut object = serde_json::Map::new();
                    object.insert(
                        RULES["jsonAnswerKey"].as_str().unwrap().to_owned(),
                        Value::String(text),
                    );
                    Value::Object(object).to_string()
                } else {
                    text
                }
            };
            for item in self
                .constraints
                .iter_mut()
                .filter(|item| item.kind == "labels" && item.status == "applied")
            {
                item.status = "unmet";
                unmet.push(
                    RULES["refusal"]
                        .as_str()
                        .unwrap()
                        .replace("{kind}", item.kind)
                        .replace("{text}", &item.text),
                );
            }
            for item in self.constraints.iter_mut().filter(|item| {
                item.kind == "language"
                    && item.status == "applied"
                    && target != RULES["refusalLanguage"].as_str()
            }) {
                item.status = "unmet";
                unmet.push(
                    RULES["refusal"]
                        .as_str()
                        .unwrap()
                        .replace("{kind}", item.kind)
                        .replace("{text}", &item.text),
                );
            }
            answer.answer = refuse(&unmet);
            for item in self
                .constraints
                .iter_mut()
                .filter(|item| item.kind == "length" && item.status == "applied")
            {
                let (mode, count) = item.value.split_once('|').unwrap();
                let words = pattern(RULES["word"].as_str().unwrap())
                    .find_iter(&answer.answer)
                    .count();
                let comparison = compare_decimals(&words.to_string(), count);
                if if mode == "exactly" {
                    !comparison.is_eq()
                } else {
                    comparison.is_gt()
                } {
                    item.status = "unmet";
                    unmet.push(
                        RULES["refusal"]
                            .as_str()
                            .unwrap()
                            .replace("{kind}", item.kind)
                            .replace("{text}", &item.text),
                    );
                    answer.answer = refuse(&unmet);
                }
            }
            answer.intent = "request_constraint_refusal".to_owned();
        }
        for item in &self.constraints {
            let detail = format!(
                "{}[{}]:{}:{}:{}",
                item.role, item.index, item.kind, item.status, item.text
            );
            answer.thinking_steps.push(ThinkingStep::new(
                answer.thinking_steps.len() as u32,
                "request_constraint",
                detail,
                "high",
                "request_context",
            ));
        }
        answer.links_notation.push_str(&format!(
            "\n({} ({} {}))",
            "request_context",
            "answer",
            serde_json::to_string(&answer.answer).unwrap()
        ));
        answer
    }
}

pub(super) fn compose_final(
    messages: &[ChatMessage],
    text: &str,
    steps: Vec<ThinkingStep>,
) -> SymbolicAnswer {
    let mut answer = answer(text, "agentic_final");
    answer.thinking_steps = steps;
    RequestContext::new(messages).compose(answer)
}

pub(super) fn final_message(
    messages: &[ChatMessage],
    text: &str,
    steps: Vec<ThinkingStep>,
) -> ChatMessage {
    let composed = compose_final(messages, text, steps);
    let mut message = ChatMessage::assistant(composed.answer);
    if !composed.thinking_steps.is_empty() {
        message.reasoning = crate::engine::render_thinking_steps(&composed.thinking_steps);
        message.reasoning_content.clone_from(&message.reasoning);
        message.thinking_steps = composed.thinking_steps;
    }
    message
}

fn subject(text: &str) -> String {
    text.to_lowercase()
        .split_whitespace()
        .map(|word| RULES["subjectAliases"][word].as_str().unwrap_or(word))
        .filter(|word| {
            !RULES["subjectModifiers"]
                .as_array()
                .unwrap()
                .iter()
                .any(|modifier| modifier.as_str() == Some(word))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn compare_decimals(left: &str, right: &str) -> std::cmp::Ordering {
    fn parts(value: &str) -> (bool, &str, &str) {
        let clean = value.strip_prefix('-').unwrap_or(value);
        let (whole, fraction) = clean.split_once('.').unwrap_or((clean, ""));
        let whole = whole.trim_start_matches('0');
        let fraction = fraction.trim_end_matches('0');
        (
            value.starts_with('-') && (!whole.is_empty() || !fraction.is_empty()),
            whole,
            fraction,
        )
    }
    let (negative_a, whole_a, fraction_a) = parts(left);
    let (negative_b, whole_b, fraction_b) = parts(right);
    if negative_a != negative_b {
        return negative_b.cmp(&negative_a);
    }
    let width = fraction_a.len().max(fraction_b.len());
    let pad = |fraction: &str| format!("{fraction}{}", "0".repeat(width - fraction.len()));
    let result = whole_a
        .len()
        .cmp(&whole_b.len())
        .then_with(|| whole_a.cmp(whole_b))
        .then_with(|| pad(fraction_a).cmp(&pad(fraction_b)));
    if negative_a { result.reverse() } else { result }
}

fn answer(text: &str, intent: &str) -> SymbolicAnswer {
    SymbolicAnswer {
        answer: text.to_owned(),
        intent: intent.to_owned(),
        confidence: 1.0,
        thinking_steps: Vec::new(),
        evidence_links: Vec::new(),
        links_notation: format!(
            "({} ({} {intent}) ({} {}))",
            "request_context",
            "intent",
            "answer",
            serde_json::to_string(text).unwrap()
        ),
        execution_recipe: None,
    }
}
