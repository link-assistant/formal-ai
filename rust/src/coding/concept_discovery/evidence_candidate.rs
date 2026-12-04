//! Bring a retrieved concept sense and its licence to the composer.

use super::{CONCEPT_SENSE_KIND, CandidatePart, ConceptEvidence};

/// A retrieved sense, as a candidate the composer can read.
///
/// The candidate's kind is `concept_sense`, which ranks *after* `source_program`, so a
/// retrieved definition never outranks a retrieved implementation (issue #1138,
/// plan 01 L9).
///
/// `code` is `None` by construction. The Rosetta Code precedent
/// (`docs/meta-algorithm.md:897-901`) is binding: retrieved text under a
/// share-alike or non-commercial licence is shown and attributed, never
/// inserted into a generated program. A `concept_sense` exists to let the
/// composer reach *seeded structure* through a definition, not to supply
/// program text.
///
/// **Recorded deviation from plan 01 L9.** The plan adds `source_id`,
/// `sha256`, `fetched_at` and `license` fields to [`ConceptEvidence`].
/// `tests/unit/coding_discovery/concepts.rs` constructs the record with a
/// four-field struct literal and no `..Default::default()`, so adding a field
/// breaks a test written in wave T to pin this shape. The provenance is
/// therefore *derived* rather than duplicated: the licence comes from the
/// sources registry entry whose id the evidence URL names, which has the
/// further virtue that a licence can only ever be stated once, in the registry.
#[must_use]
pub fn concept_candidate(evidence: &ConceptEvidence) -> CandidatePart {
    let (source_id, license) = registry_licence(&evidence.source_url);
    CandidatePart {
        id: format!("concept_sense:{}", evidence.phrase),
        kind: CONCEPT_SENSE_KIND.to_owned(),
        label: evidence.definition.clone(),
        language: None,
        // A gloss is evidence, never a program.
        code: None,
        callable_name: None,
        callable_contract: None,
        source_tests: Vec::new(),
        license,
        source_url: evidence.source_url.clone(),
        // The digest of the quoted gloss, which is what this candidate carries.
        // The digest of the whole page lives on `ConceptSense` and in the sense
        // ledger; claiming it here would attribute a page to a sentence.
        sha256: crate::source_fetch::sha256_hex(evidence.definition.as_bytes()),
        fetched_at: String::new(),
        score: f64::from(u8::from(!source_id.is_empty())),
    }
}

/// The registry source an evidence URL belongs to, and the licence it declares.
///
/// Matched by registry id inside the URL's host rather than by a host list in
/// Rust, so a source that changes its API host keeps its licence and a source
/// nobody declared is reported as having no stated licence rather than being
/// given one.
fn registry_licence(source_url: &str) -> (String, String) {
    let host = source_url
        .split_once("://")
        .map_or(source_url, |(_, rest)| {
            rest.split('/').next().unwrap_or(rest)
        });
    crate::seed::source_registry()
        .into_iter()
        .find(|record| record.host() == host || host.contains(&record.id))
        .map_or_else(
            || (String::new(), String::from("license_unstated")),
            |record| (record.id, record.license_name),
        )
}
