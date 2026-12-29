//! Trace, evidence, and reader-facing projections of a synthesised guide.
//!
//! The three projections are derived from the same [`HowToGuide`] value, so a
//! rendered guide can never claim a step the trace does not account for.
//!
//! Two kinds of text meet here and are kept strictly apart (R379,
//! `docs/design/no-hardcoded-natural-language.md`):
//!
//! * the trace and evidence projections are *records* — an event slug plus
//!   `key=value` fields, built through [`crate::trace_record`] so the field
//!   names stay tokens rather than sentences;
//! * the reader-facing projection is *prose* — every heading, connective, and
//!   sentence is looked up from `data/seed/multilingual-responses-procedure.lino`
//!   under a `how_to_guide_*` intent, which is what lets the same guide render
//!   in any seeded language.

use crate::event_log::EventLog;
use crate::seed::localized_response;
use crate::trace_record;

use super::{GuideConflict, GuideStep, HowToGuide, MIN_ACCEPTED_STEPS};

/// Event slugs. These name decisions in the evidence log; they are identifiers,
/// not interface text, and are never shown to a reader.
const EVENT_BOUNDS: &str = "how_to:bounds";
const EVENT_SOURCE: &str = "how_to:source";
const EVENT_COPIED_SOURCE: &str = "how_to:copied_source";
const EVENT_CONFLICT: &str = "conflict:source_disagreement";
const EVENT_STEP: &str = "how_to:step";
const EVENT_INSUFFICIENT_EVIDENCE: &str = "how_to:insufficient_evidence";

/// The tier a copied page carries once the #709 policy has demoted it.
const TIER_UNORIGINAL: &str = "unoriginal";

/// The language a guide renders in when the caller does not ask for one.
const DEFAULT_LANGUAGE: &str = "en";

/// How many hex characters of a digest a reader-facing citation shows.
const DIGEST_PREFIX: usize = 12;

/// Deterministic trace lines, one per decision, in a stable order.
pub fn trace(guide: &HowToGuide) -> String {
    let mut lines = vec![trace_record::event(EVENT_BOUNDS, &bounds_payload(guide))];
    for outcome in &guide.outcomes {
        lines.push(trace_record::event(EVENT_SOURCE, &outcome.trace_payload()));
    }
    for copy in &guide.copies {
        lines.push(trace_record::event(
            EVENT_COPIED_SOURCE,
            &copied_source_payload(copy),
        ));
    }
    for conflict in &guide.conflicts {
        lines.push(trace_record::event(
            EVENT_CONFLICT,
            &conflict_payload(conflict),
        ));
    }
    for (index, step) in guide.steps.iter().enumerate() {
        lines.push(trace_record::event(
            EVENT_STEP,
            &step_payload(index, &step.provenance()),
        ));
    }
    if !guide.is_sufficient() {
        lines.push(trace_record::event(
            EVENT_INSUFFICIENT_EVIDENCE,
            &insufficient_evidence_payload(guide),
        ));
    }
    lines.join("\n")
}

/// Append every retrieval and policy decision as evidence events.
pub fn record(guide: &HowToGuide, log: &mut EventLog) {
    let mut record = |kind: &'static str, payload: String| {
        crate::dialog_log::structured_log::event(
            "debug",
            "procedure.retrieval",
            || kind.to_owned(),
            || serde_json::json!({"detail": &payload}),
        );
        log.append(kind, payload);
    };
    record(EVENT_BOUNDS, bounds_payload(guide));
    for outcome in &guide.outcomes {
        record(EVENT_SOURCE, outcome.trace_payload());
    }
    for copy in &guide.copies {
        record(EVENT_COPIED_SOURCE, copied_source_payload(copy));
    }
    for conflict in &guide.conflicts {
        record(EVENT_CONFLICT, conflict_event_payload(conflict));
    }
    for (index, step) in guide.steps.iter().enumerate() {
        record(EVENT_STEP, step_payload(index, &step.provenance()));
    }
    if !guide.is_sufficient() {
        record(
            EVENT_INSUFFICIENT_EVIDENCE,
            insufficient_evidence_payload(guide),
        );
    }
}

fn bounds_payload(guide: &HowToGuide) -> String {
    trace_record::payload_with(
        &[("task", guide.task.clone())],
        &guide.bounds.trace_payload(),
    )
}

fn copied_source_payload(copy: &str) -> String {
    trace_record::payload(&[
        ("url", copy.to_owned()),
        ("tier", TIER_UNORIGINAL.to_owned()),
    ])
}

fn conflict_payload(conflict: &GuideConflict) -> String {
    trace_record::payload(&[
        ("action", conflict.action.clone()),
        ("kept", conflict.kept_source.clone()),
        ("dropped", conflict.dropped_source.clone()),
    ])
}

fn conflict_event_payload(conflict: &GuideConflict) -> String {
    trace_record::join(
        &conflict_payload(conflict),
        &trace_record::payload(&[("dropped_text", conflict.dropped_text.clone())]),
    )
}

fn step_payload(index: usize, provenance: &str) -> String {
    trace_record::payload_with(&[("rank", (index + 1).to_string())], provenance)
}

fn insufficient_evidence_payload(guide: &HowToGuide) -> String {
    trace_record::payload(&[
        ("steps", guide.steps.len().to_string()),
        ("required", MIN_ACCEPTED_STEPS.to_string()),
    ])
}

/// The guide as a reader sees it, in the seeded default language.
pub fn markdown(guide: &HowToGuide) -> String {
    markdown_in(guide, DEFAULT_LANGUAGE)
}

/// Present verified instructions and citations in a conversation.
pub(super) fn answer_markdown(guide: &HowToGuide, language: &str) -> String {
    let heading = chrome("how_to_guide_heading", language, &[("task", &guide.task)]);
    let primary = crate::seed::source_registry()
        .into_iter()
        .filter(|source| source.how_to_role == crate::seed::HowToRole::Primary)
        .find_map(|source| {
            let steps: Vec<_> = guide
                .steps
                .iter()
                .filter(|step| step.source_id == source.id)
                .collect();
            (steps.len() >= MIN_ACCEPTED_STEPS).then_some(steps)
        });
    // A complete publisher method reads as one procedure. Other captures still
    // inform conflict resolution and remain visible in the diagnostic guide.
    let steps = primary.unwrap_or_else(|| guide.steps.iter().collect());
    let instructions = steps
        .iter()
        .enumerate()
        .map(|(index, step)| format!("{}. {}", index + 1, step.text))
        .collect::<Vec<_>>()
        .join("\n");
    let mut sources = vec![chrome("how_to_guide_sources_heading", language, &[])];
    append_citations(steps, language, &mut sources);
    [heading, instructions, sources.join("\n")].join("\n\n")
}

/// The guide as a reader sees it: numbered steps, each with the source it came
/// from, followed by the sources consulted and the licenses their bytes carry.
///
/// Every fragment of prose comes from the seed, so asking for another language
/// re-renders the same evidence rather than translating it after the fact.
pub fn markdown_in(guide: &HowToGuide, language: &str) -> String {
    let mut sections = vec![chrome(
        "how_to_guide_heading",
        language,
        &[("task", &guide.task)],
    )];
    if guide.is_sufficient() {
        let mut steps = Vec::new();
        for (index, step) in guide.steps.iter().enumerate() {
            steps.push(chrome(
                "how_to_guide_step",
                language,
                &[
                    ("rank", &(index + 1).to_string()),
                    ("text", &step.text),
                    ("source", &step.source_name),
                    ("license", &step.license_name),
                    (
                        "digest",
                        &step.sha256[..step.sha256.len().min(DIGEST_PREFIX)],
                    ),
                ],
            ));
        }
        sections.push(steps.join("\n"));
    } else {
        sections.push(chrome(
            "how_to_guide_insufficient_evidence",
            language,
            &[
                ("steps", &guide.steps.len().to_string()),
                ("required", &MIN_ACCEPTED_STEPS.to_string()),
            ],
        ));
    }
    sections.push(sources_section(guide, language));
    if !guide.conflicts.is_empty() {
        let mut lines = vec![chrome("how_to_guide_conflicts_heading", language, &[])];
        for conflict in &guide.conflicts {
            lines.push(chrome(
                "how_to_guide_conflict",
                language,
                &[
                    ("action", &conflict.action),
                    ("kept", &conflict.kept_source),
                    ("dropped", &conflict.dropped_source),
                    ("text", &conflict.dropped_text),
                ],
            ));
        }
        sections.push(lines.join("\n"));
    }
    if !guide.copies.is_empty() {
        let mut lines = vec![chrome("how_to_guide_copies_heading", language, &[])];
        for copy in &guide.copies {
            lines.push(chrome("how_to_guide_copy", language, &[("url", copy)]));
        }
        sections.push(lines.join("\n"));
    }
    sections.push(chrome(
        "how_to_guide_bounds",
        language,
        &[("bounds", &guide.bounds.trace_payload())],
    ));
    sections.join("\n\n")
}

fn sources_section(guide: &HowToGuide, language: &str) -> String {
    let mut lines = vec![chrome("how_to_guide_sources_heading", language, &[])];
    for outcome in &guide.outcomes {
        lines.push(chrome(
            "how_to_guide_source_outcome",
            language,
            &[
                ("source", &outcome.source_id),
                ("status", &outcome.status),
                ("pages", &outcome.pages.to_string()),
                ("steps", &outcome.steps.to_string()),
                ("detail", &outcome.detail),
            ],
        ));
    }
    append_citations(&guide.steps, language, &mut lines);
    lines.join("\n")
}

fn append_citations<'a>(
    steps: impl IntoIterator<Item = &'a GuideStep>,
    language: &str,
    lines: &mut Vec<String>,
) {
    for step in steps {
        // Cite the page a reader can open, not the API endpoint the bytes were
        // fetched through (issue #1632); the capture URL stays in the evidence.
        let url = crate::seed::source_record(&step.source_id)
            .and_then(|record| record.article_url(&step.source_url))
            .unwrap_or_else(|| step.source_url.clone());
        // Readers see the decoded article address and the licence deed
        // without its trailing slash (issue #1668), whichever surface prints
        // the guide.
        let citation = crate::protocol::readable_url::readable_urls(&chrome(
            "how_to_guide_citation",
            language,
            &[
                ("source", &step.source_id),
                ("url", &url),
                ("license", &step.license_name),
                ("license_url", &step.license_url),
            ],
        ));
        if !lines.contains(&citation) {
            lines.push(citation);
        }
    }
}

/// Look up one seeded guide phrase and substitute its named fields.
///
/// The lookup goes through [`localized_response`] so an unseeded language falls
/// back the way `data/seed/languages.lino` declares, rather than silently
/// answering in English.
fn chrome(intent: &str, language: &str, values: &[(&str, &str)]) -> String {
    let mut rendered = localized_response(intent, language).unwrap_or_default();
    for (name, value) in values {
        rendered = rendered.replace(&format!("{{{name}}}"), value);
    }
    rendered
}

/// A character inside a written word: alphanumeric, or a combining mark (a
/// Devanagari virama is a mark, not alphanumeric).
fn word_character(character: char) -> bool {
    use unicode_general_category::{GeneralCategory, get_general_category};
    character.is_alphanumeric()
        || matches!(
            get_general_category(character),
            GeneralCategory::NonspacingMark
                | GeneralCategory::SpacingMark
                | GeneralCategory::EnclosingMark
        )
}

/// The task as the user wrote it, for headings and replies.
///
/// The task is extracted from the normalized prompt, which is lowercased and
/// has its punctuation folded to spaces, so a heading built from it read
/// "Как пользоваться obs для записи…" (issue #1668). This finds the task's
/// words, in order, among the prompt's own words and returns that stretch of
/// the prompt, so "OBS" and "Wi-Fi" keep their spelling; any other mark between
/// two task words folds to a space. A task that does not
/// appear word for word (a spelling correction or an expanded contraction)
/// is returned unchanged.
#[must_use]
pub fn task_in_prompt_casing(prompt: &str, task: &str) -> String {
    let wanted: Vec<&str> = task.split_whitespace().collect();
    let mut words: Vec<(usize, usize)> = Vec::new();
    let mut start = None;
    for (index, character) in prompt.char_indices().chain([(prompt.len(), ' ')]) {
        match (word_character(character), start) {
            (true, None) => start = Some(index),
            (false, Some(begin)) => {
                words.push((begin, index));
                start = None;
            }
            _ => {}
        }
    }
    if wanted.is_empty() || wanted.len() > words.len() {
        return task.to_owned();
    }
    (0..=words.len() - wanted.len())
        .find(|&first| {
            wanted.iter().enumerate().all(|(offset, word)| {
                let (begin, end) = words[first + offset];
                prompt[begin..end].to_lowercase() == *word
            })
        })
        .map_or_else(
            || task.to_owned(),
            |first| {
                let matched = &words[first..first + wanted.len()];
                let mut text = String::from(&prompt[matched[0].0..matched[0].1]);
                for pair in matched.windows(2) {
                    let gap = &prompt[pair[0].1..pair[1].0];
                    text.push_str(if gap.chars().all(task_gap_character) {
                        gap
                    } else {
                        " "
                    });
                    text.push_str(&prompt[pair[1].0..pair[1].1]);
                }
                text
            },
        )
}

/// A character the prompt may keep between two task words: spacing and the
/// joiners of one written word ("Wi-Fi", "don't", "Node.js", "TCP/IP").
/// Anything else, such as a template brace in "how to {task} it {k}", folds
/// to one space, as the normalized task did (issue #918).
fn task_gap_character(character: char) -> bool {
    character.is_whitespace() || matches!(character, '-' | '\'' | '\u{2019}' | '.' | '/')
}
