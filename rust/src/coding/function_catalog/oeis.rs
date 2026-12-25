//! Bounded discovery of integer-sequence programs from the official OEIS API.
//!
//! Search results are only hypotheses. A result becomes executable when its
//! source definition can be reduced to a deliberately small arithmetic or
//! linear-recurrence grammar and the resulting program passes the task's
//! examples in the ordinary composition sandbox.

use std::collections::BTreeSet;

use serde::Deserialize;

use crate::coding::fragment_catalog::FragmentCatalog;
use crate::coding::ir_lowering::lowering_for;
use crate::coding::program_ir::{IrNode, IrType, ProgramIr, ReuseMode};
use crate::coding::python_render::{render_function, runtime_template};
use crate::coding::task_spec::CodingTaskSpec;
use crate::seed::SourceRecord;
use crate::source_fetch::{CachedSourceClient, FetchError, SourceCapture, SourceTransport};

const MAX_REFERENCES: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SequenceProgram {
    pub id: String,
    pub label: String,
    pub source: String,
    pub callable_name: String,
    pub source_url: String,
    pub sha256: String,
    pub fetched_at: String,
    pub license: String,
    pub composition: String,
    /// The source-neutral derivation when this candidate came from a parsed
    /// recurrence rather than a directly reusable formula.
    pub program_ir: Option<ProgramIr>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SequenceDiscovery {
    pub programs: Vec<SequenceProgram>,
    pub diagnostics: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct Record {
    number: u64,
    #[serde(default)]
    data: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    comment: Vec<String>,
    #[serde(default)]
    link: Vec<String>,
    #[serde(default)]
    xref: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct LinearRecurrence {
    coefficients: Vec<i128>,
    initial: Vec<i128>,
}

/// Discover source-backed sequence programs only for task shapes that expose
/// an integer sequence or a named-number membership predicate.
pub fn discover_programs<T: SourceTransport>(
    client: &CachedSourceClient<T>,
    spec: &CodingTaskSpec,
) -> SequenceDiscovery {
    let Some(source) = crate::seed::source_record("oeis") else {
        return SequenceDiscovery {
            programs: Vec::new(),
            diagnostics: vec!["oeis:source_registry_missing".to_owned()],
        };
    };
    let queries = research_queries(spec);
    let mut diagnostics = Vec::new();
    let mut programs = Vec::new();
    for query in queries {
        match discover_query(client, spec, &source, &query) {
            Ok((mut found, mut misses)) => {
                programs.append(&mut found);
                diagnostics.append(&mut misses);
            }
            Err(error) => diagnostics.push(format!("oeis:{query}:{error}")),
        }
    }
    programs.sort_by(|left, right| left.id.cmp(&right.id));
    programs.dedup_by(|left, right| left.id == right.id);
    SequenceDiscovery {
        programs,
        diagnostics,
    }
}

fn discover_query<T: SourceTransport>(
    client: &CachedSourceClient<T>,
    spec: &CodingTaskSpec,
    source: &SourceRecord,
    query: &str,
) -> Result<(Vec<SequenceProgram>, Vec<String>), FetchError> {
    let (_, initial) = fetch_records(client, &source.api_url(&[("query", query)]), None)?;
    let mut ids = initial
        .first()
        .map(|record| vec![record.number])
        .unwrap_or_default();
    ids.extend(referenced_ids(&initial));
    let mut seen = BTreeSet::new();
    let mut programs = Vec::new();
    let mut diagnostics = Vec::new();
    for id in ids
        .into_iter()
        .filter(|id| seen.insert(*id))
        .take(1 + MAX_REFERENCES)
    {
        let root = source.api.split("/search").next().unwrap_or(&source.api);
        let url = format!("{root}/A{id:06}?fmt=json");
        let (capture, records) = match fetch_records(client, &url, Some(id)) {
            Ok(result) => result,
            Err(error) => {
                diagnostics.push(format!("oeis:{url}:{error}"));
                continue;
            }
        };
        let Some(record) = records.into_iter().next() else {
            continue;
        };
        programs.extend(programs_for_record(spec, &record, &capture, source));
        if programs.len() >= 4 {
            break;
        }
    }
    Ok((programs, diagnostics))
}

fn fetch_records<T: SourceTransport>(
    client: &CachedSourceClient<T>,
    url: &str,
    record_id: Option<u64>,
) -> Result<(SourceCapture, Vec<Record>), FetchError> {
    let fetch = || {
        client
            .fetch(url)
            .inspect_err(|error| trace_records(record_id, None, Err(error)))
    };
    // A single lost response can hide the only usable cross-reference.
    // Retry an idempotent read once, never a refusal, parse or cache failure.
    let capture = match fetch() {
        Err(
            FetchError::Transport(_)
            | FetchError::HttpStatus {
                status: 408 | 500 | 502..=504,
                ..
            },
        ) => fetch()?,
        other => other?,
    };
    let records = parse_records(&capture);
    trace_records(record_id, Some(&capture), records.as_ref().map(Vec::len));
    Ok((capture, records?))
}

fn trace_records(
    record_id: Option<u64>,
    capture: Option<&SourceCapture>,
    result: Result<usize, &FetchError>,
) {
    if !crate::solver_config::flag_enabled("FORMAL_AI_TRACE_REQUESTS") {
        return;
    }
    let outcome = match result {
        Ok(_) => "parsed",
        Err(_) if capture.is_some() => "invalid_json",
        Err(error) => error.kind(),
    };
    let http_status = match result {
        Err(FetchError::HttpStatus { status, .. }) => Some(*status),
        _ => None,
    };
    // Searches can contain user text. Record only the source outcome and
    // public sequence number, even when verbose request tracing is enabled.
    crate::dialog_log::structured_log::event(
        "trace",
        module_path!(),
        || "oeis_discovery_fetch".to_owned(),
        || {
            serde_json::json!({
                "operation": if record_id.is_some() { "record" } else { "search" },
                "record_id": record_id,
                "outcome": outcome,
                "records": result.ok(),
                "cached": capture.map(SourceCapture::cached),
                "http_status": http_status,
            })
        },
    );
}

/// The statements an OEIS record payload carries -- each record's name, its
/// data terms and its comment lines -- the bespoke side of the issue #1163 R3
/// comparison with the generic page formalizer.
#[must_use]
pub fn record_statements(bytes: &[u8]) -> Vec<String> {
    serde_json::from_slice::<Vec<Record>>(bytes)
        .or_else(|_| serde_json::from_slice::<Record>(bytes).map(|record| vec![record]))
        .unwrap_or_default()
        .into_iter()
        .flat_map(|record| [record.name, record.data].into_iter().chain(record.comment))
        .filter(|statement| !statement.trim().is_empty())
        .collect()
}

fn parse_records(capture: &SourceCapture) -> Result<Vec<Record>, FetchError> {
    if let Ok(records) = serde_json::from_slice::<Vec<Record>>(capture.bytes()) {
        return Ok(records);
    }
    serde_json::from_slice::<Record>(capture.bytes())
        .map(|record| vec![record])
        .map_err(|error| {
            FetchError::Transport(format!(
                "oeis_invalid_json:{}:{error}",
                capture.source_url()
            ))
        })
}

fn referenced_ids(records: &[Record]) -> Vec<u64> {
    let mut ids = Vec::new();
    for record in records {
        for text in std::iter::once(&record.name)
            .chain(record.comment.iter())
            .chain(record.xref.iter())
            .chain(record.link.iter())
        {
            ids.extend(oeis_ids_in(text));
        }
    }
    ids
}

fn oeis_ids_in(text: &str) -> Vec<u64> {
    let bytes = text.as_bytes();
    let mut ids = Vec::new();
    for index in 0..bytes.len().saturating_sub(6) {
        let end = index + 7;
        if bytes[index] != b'A'
            || end > bytes.len()
            || !bytes[index + 1..end].iter().all(u8::is_ascii_digit)
            || bytes.get(end).is_some_and(u8::is_ascii_digit)
        {
            continue;
        }
        if let Ok(id) = text[index + 1..end].parse::<u64>() {
            ids.push(id);
        }
    }
    ids
}

fn programs_for_record(
    spec: &CodingTaskSpec,
    record: &Record,
    capture: &SourceCapture,
    source: &SourceRecord,
) -> Vec<SequenceProgram> {
    let mut programs = Vec::new();
    if boolean_examples(spec)
        && let Some(formula) = arithmetic_formula(&record.name)
    {
        for start in [0, 1] {
            let body = formula_membership_body(&spec.parameters[0].name, &formula, start);
            programs.push(sequence_program(
                spec,
                record,
                capture,
                source,
                &format!("formula-membership-start-{start}"),
                &body,
                format!("oeis_formula_membership(index_start={start})"),
            ));
        }
    }
    if integer_examples(spec)
        && let Some(recurrence) = linear_recurrence(&record.name)
    {
        for (divisor, offset) in matching_index_maps(spec, record) {
            let ir = recurrence_ir(spec, &recurrence, divisor, offset, record, capture, source);
            programs.push(sequence_program_from_ir(
                spec,
                record,
                capture,
                source,
                &format!("linear-recurrence-divisor-{divisor}-offset-{offset}"),
                ir,
                format!("oeis_linear_recurrence(index=floor(n/{divisor})+{offset})"),
            ));
        }
    }
    programs
}

fn sequence_program(
    spec: &CodingTaskSpec,
    record: &Record,
    capture: &SourceCapture,
    registry_source: &SourceRecord,
    variant: &str,
    body: &str,
    composition: String,
) -> SequenceProgram {
    SequenceProgram {
        id: format!("A{:06}:{variant}", record.number),
        label: record_label(record),
        source: render_function(spec, body, []),
        callable_name: spec.name.clone(),
        source_url: capture.source_url().to_owned(),
        sha256: capture.sha256().to_owned(),
        fetched_at: capture.fetched_at().to_owned(),
        license: registry_source.license_name.clone(),
        composition,
        program_ir: None,
    }
}

fn sequence_program_from_ir(
    spec: &CodingTaskSpec,
    record: &Record,
    capture: &SourceCapture,
    registry_source: &SourceRecord,
    variant: &str,
    program_ir: ProgramIr,
    composition: String,
) -> SequenceProgram {
    let catalog = FragmentCatalog::bootstrap();
    let source = lowering_for("python")
        .and_then(|lowering| lowering.lower(&program_ir, &catalog).ok())
        .unwrap_or_default();
    SequenceProgram {
        id: format!("A{:06}:{variant}", record.number),
        label: record_label(record),
        source,
        callable_name: spec.name.clone(),
        source_url: capture.source_url().to_owned(),
        sha256: capture.sha256().to_owned(),
        fetched_at: capture.fetched_at().to_owned(),
        license: registry_source.license_name.clone(),
        composition,
        program_ir: Some(program_ir),
    }
}

fn research_queries(spec: &CodingTaskSpec) -> Vec<String> {
    if boolean_examples(spec) && spec.parameters.len() == 1 {
        let terms = spec
            .name
            .split('_')
            .filter(|term| !matches!(*term, "is" | "check" | "test" | "number"))
            .collect::<Vec<_>>();
        if !terms.is_empty() {
            return vec![terms.join(" ")];
        }
    }
    if integer_examples(spec)
        && let Some(query) = tiling_query(&spec.requirement_sentences.join(" "))
    {
        return vec![query];
    }
    Vec::new()
}

fn tiling_query(text: &str) -> Option<String> {
    let normalized = crate::engine::normalize_prompt(text);
    let tokens = normalized.split_whitespace().collect::<Vec<_>>();
    let dimension_windows = tokens
        .windows(3)
        .enumerate()
        .filter(|(_, window)| {
            window[1] == "x" && dimension_token(window[0]) && dimension_token(window[2])
        })
        .collect::<Vec<_>>();
    let (first_index, _) = dimension_windows.first()?;
    let (last_index, dimensions) = dimension_windows.last()?;
    // Window indices are token offsets: when the last window starts at or
    // before the first window's end (a single "4 x 6" window, or cuboid
    // "3 x 4 x 5" chains), no tokens lie between them, so no object noun
    // exists and the source query is skipped rather than slicing in reverse.
    let object = tokens
        .get(first_index + 3..*last_index)?
        .iter()
        .copied()
        .find(|token| token.chars().count() > 2)
        .map(singularize_english_noun)?;
    Some(template(
        "oeis_dimension_query",
        &[
            ("left", dimensions[0]),
            ("right", dimensions[2]),
            ("object", &object),
        ],
    ))
}

/// Reduce the tile noun to the form sequence indexes conventionally use.
///
/// The dimension grammar already establishes that this token names the repeated
/// object; the morphology is deliberately domain-neutral (`berries`, `boxes`,
/// `dominoes`, `tiles`) rather than a list of benchmark objects.
fn singularize_english_noun(word: &str) -> String {
    if word.len() > 4
        && let Some(stem) = word.strip_suffix("ies")
    {
        return format!("{stem}y");
    }
    if word.len() > 4
        && ["ches", "shes", "xes", "zes", "ses", "oes"]
            .iter()
            .any(|suffix| word.ends_with(suffix))
    {
        return word[..word.len() - 2].to_owned();
    }
    if word.len() > 3 && word.ends_with('s') && !word.ends_with("ss") {
        return word[..word.len() - 1].to_owned();
    }
    word.to_owned()
}

fn dimension_token(token: &str) -> bool {
    token.chars().all(|character| character.is_ascii_digit())
        || (token.len() == 1 && token.chars().all(char::is_alphabetic))
}

fn boolean_examples(spec: &CodingTaskSpec) -> bool {
    !spec.examples.is_empty()
        && spec
            .examples
            .iter()
            .all(|example| matches!(example.expected.trim(), "True" | "False"))
}

fn integer_examples(spec: &CodingTaskSpec) -> bool {
    spec.parameters.len() == 1
        && !spec.examples.is_empty()
        && spec.examples.iter().all(|example| {
            example.arguments.len() == 1
                && example.arguments[0].trim().parse::<i128>().is_ok()
                && example.expected.trim().parse::<i128>().is_ok()
        })
}

fn arithmetic_formula(name: &str) -> Option<String> {
    let expression = name
        .split_once(':')
        .map(|(_, expression)| expression)
        .or_else(|| name.split_once("a(n) =").map(|(_, expression)| expression))?
        .split('.')
        .next()?
        .trim()
        .replace('^', "**");
    let compact = expression.replace(' ', "");
    if !compact.contains('n')
        || compact
            .split_once('(')
            .is_some_and(|(callee, _)| callee == "a")
        || !compact.chars().all(|character| {
            character.is_ascii_digit()
                || matches!(character, 'n' | '+' | '-' | '*' | '/' | '(' | ')')
        })
    {
        return None;
    }
    Some(compact)
}

fn formula_membership_body(parameter: &str, formula: &str, start: usize) -> String {
    let expression = replace_variable(formula, "source_index");
    let start = start.to_string();
    let expression = template(
        "oeis_formula_membership",
        &[
            ("start", &start),
            ("expression", &expression),
            ("parameter", parameter),
        ],
    );
    template("python_return", &[("expression", &expression)])
}

fn replace_variable(expression: &str, replacement: &str) -> String {
    expression
        .chars()
        .map(|character| {
            if character == 'n' {
                replacement.to_owned()
            } else {
                character.to_string()
            }
        })
        .collect()
}

fn linear_recurrence(name: &str) -> Option<LinearRecurrence> {
    let normalized = name.replace(' ', "");
    let normalized = normalized.trim_end_matches('.');
    let (transition, bases) = normalized.strip_prefix("a(n)=")?.split_once(",with")?;
    let first_end = transition.find("a(n-1)")?;
    let first = parse_coefficient(&transition[..first_end])?;
    let second_start = first_end + "a(n-1)".len();
    let second_end = transition.find("a(n-2)")?;
    let second = parse_coefficient(&transition[second_start..second_end])?;
    let (base_zero, base_one) = bases.split_once(',')?;
    Some(LinearRecurrence {
        coefficients: vec![first, second],
        initial: vec![
            base_zero.strip_prefix("a(0)=")?.parse().ok()?,
            base_one.strip_prefix("a(1)=")?.parse().ok()?,
        ],
    })
}

fn parse_coefficient(value: &str) -> Option<i128> {
    let value = value.trim_end_matches('*');
    match value {
        "" | "+" => Some(1),
        "-" => Some(-1),
        _ => value.parse().ok(),
    }
}

fn matching_index_maps(spec: &CodingTaskSpec, record: &Record) -> Vec<(i128, i128)> {
    let terms = record
        .data
        .split(',')
        .filter_map(|term| term.trim().parse::<i128>().ok())
        .collect::<Vec<_>>();
    let examples = spec
        .examples
        .iter()
        .filter_map(|example| {
            Some((
                example.arguments.first()?.trim().parse::<i128>().ok()?,
                example.expected.trim().parse::<i128>().ok()?,
            ))
        })
        .collect::<Vec<_>>();
    let mut maps = Vec::new();
    for divisor in 1..=6 {
        for offset in -3..=3 {
            let matches = examples.iter().all(|(argument, expected)| {
                if argument % divisor != 0 {
                    return *expected == 0;
                }
                let index = argument / divisor + offset;
                usize::try_from(index)
                    .ok()
                    .and_then(|index| terms.get(index))
                    == Some(expected)
            });
            if matches {
                maps.push((divisor, offset));
            }
        }
    }
    maps
}

fn recurrence_ir(
    spec: &CodingTaskSpec,
    recurrence: &LinearRecurrence,
    divisor: i128,
    offset: i128,
    _record: &Record,
    capture: &SourceCapture,
    registry_source: &SourceRecord,
) -> ProgramIr {
    let parameter = &spec.parameters[0].name;
    let state = recurrence
        .coefficients
        .iter()
        .enumerate()
        .map(|(index, _)| format!("previous_{}", index + 1))
        .collect::<Vec<_>>();
    let mut terms = recurrence
        .coefficients
        .iter()
        .zip(&state)
        .map(|(coefficient, name)| IrNode::Apply {
            fragment: "integer_multiply".to_owned(),
            arguments: vec![
                integer_literal(*coefficient),
                IrNode::Parameter {
                    name: name.clone(),
                    ty: IrType::Integer,
                },
            ],
        });
    let first = terms.next().unwrap_or_else(|| integer_literal(0));
    let transition = terms.fold(first, |left, right| IrNode::Apply {
        fragment: "integer_add".to_owned(),
        arguments: vec![left, right],
    });
    let parameter_node = || IrNode::Parameter {
        name: parameter.clone(),
        ty: IrType::Integer,
    };
    let index = IrNode::Apply {
        fragment: "integer_add".to_owned(),
        arguments: vec![
            IrNode::Apply {
                fragment: "integer_floor_divide".to_owned(),
                arguments: vec![parameter_node(), integer_literal(divisor)],
            },
            integer_literal(offset),
        ],
    };
    ProgramIr {
        name: spec.name.clone(),
        parameters: vec![(parameter.clone(), IrType::Integer)],
        result: IrType::Integer,
        body: IrNode::Condition {
            test: Box::new(IrNode::Apply {
                fragment: "integer_divisible".to_owned(),
                arguments: vec![parameter_node(), integer_literal(divisor)],
            }),
            then_branch: Box::new(IrNode::Recurrence {
                state,
                base: recurrence
                    .initial
                    .iter()
                    .copied()
                    .map(integer_literal)
                    .collect(),
                transition: Box::new(transition),
                index: Box::new(index),
            }),
            else_branch: Box::new(integer_literal(0)),
        },
        fragments: vec![
            "integer_add".to_owned(),
            "integer_divisible".to_owned(),
            "integer_floor_divide".to_owned(),
            "integer_multiply".to_owned(),
        ],
        source_urls: vec![capture.source_url().to_owned()],
        source_licenses: vec![registry_source.license_name.clone()],
        reuse: ReuseMode::ShapeOnly,
    }
}

fn integer_literal(value: i128) -> IrNode {
    IrNode::Literal {
        text: value.to_string(),
        ty: IrType::Integer,
    }
}

fn template(id: &str, values: &[(&str, &str)]) -> String {
    runtime_template(id, values).unwrap_or_default()
}

fn record_label(record: &Record) -> String {
    std::iter::once(record.name.as_str())
        .chain(record.comment.iter().map(String::as_str))
        .take(4)
        .collect::<Vec<_>>()
        .join(" ")
}
