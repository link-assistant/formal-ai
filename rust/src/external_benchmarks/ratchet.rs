//! The monotonic upstream ratchet (issue #698, requirement 4).
//!
//! The repository-local suites already refuse to let a `minimum_pass_count`
//! fall. This extends the same discipline to upstream suites: a pull request
//! may neither lower a suite's floor nor rewrite a recorded upstream pass count
//! downwards, and every recorded run must still clear the floor.

use std::collections::BTreeMap;

use super::ledger::{Ledger, ResultEntry};
use super::vocabulary;

/// Check a ledger on its own: internally consistent rows that clear the floor
/// that existed when each row was recorded.
#[must_use]
pub fn violations(ledger: &Ledger) -> Vec<String> {
    let suites = ledger.suites();
    let results = ledger.results();
    let mut violations = Vec::new();

    for result in &results {
        let Some(_suite) = suites.get(&result.suite) else {
            violations.push(format!(
                "result row for `{}` has no external_benchmark_suite record",
                result.suite
            ));
            continue;
        };
        if result.passed + result.failed != result.total {
            violations.push(format!(
                "{} {}: passed={} + failed={} does not equal total={}",
                result.suite, result.date, result.passed, result.failed, result.total
            ));
        }
        if result.total != result.slice {
            violations.push(format!(
                "{} {}: total={} does not equal slice={}",
                result.suite, result.date, result.total, result.slice
            ));
        }
    }

    for (suite_id, suite) in &suites {
        check_floor(
            &mut violations,
            &results,
            suite_id,
            "minimum_pass_count",
            suite.ratchet_slice,
            suite.minimum_pass_count,
        );
        if let (Some(slice), Some(floor)) = (suite.full_slice, suite.full_minimum_pass_count) {
            check_floor(
                &mut violations,
                &results,
                suite_id,
                "full_minimum_pass_count",
                slice,
                floor,
            );
        }
    }

    violations.extend(historical_floor_violations(&results));
    violations
}

/// Check a ledger against its previous revision: nothing recorded may shrink.
#[must_use]
pub fn regressions(previous: &Ledger, current: &Ledger) -> Vec<String> {
    let mut regressions = Vec::new();
    let previous_suites = previous.suites();
    let current_suites = current.suites();

    for (suite_id, previous_suite) in &previous_suites {
        let Some(current_suite) = current_suites.get(suite_id) else {
            regressions.push(format!(
                "{suite_id}: the external_benchmark_suite record was removed"
            ));
            continue;
        };
        if current_suite.ratchet_slice == previous_suite.ratchet_slice
            && current_suite.minimum_pass_count < previous_suite.minimum_pass_count
        {
            regressions.push(format!(
                "{suite_id}: minimum_pass_count fell from {} to {}",
                previous_suite.minimum_pass_count, current_suite.minimum_pass_count
            ));
        }
        if let (Some(previous_slice), Some(previous_floor)) = (
            previous_suite.full_slice,
            previous_suite.full_minimum_pass_count,
        ) && current_suite.full_slice == Some(previous_slice)
            && current_suite.full_minimum_pass_count.unwrap_or(0) < previous_floor
        {
            let previous = previous_floor.to_string();
            let current = current_suite
                .full_minimum_pass_count
                .unwrap_or(0)
                .to_string();
            regressions.push(vocabulary::render(
                "external_benchmark_full_floor_regression",
                &[
                    ("suite", suite_id),
                    ("previous", &previous),
                    ("current", &current),
                ],
            ));
        }
    }

    let current_results = index_results(&current.results());
    for (key, previous_result) in index_results(&previous.results()) {
        match current_results.get(&key) {
            None => regressions.push(format!(
                "{} {}: the recorded result row at slice {} was removed",
                key.0, key.1, key.2
            )),
            Some(current_result) if current_result.passed < previous_result.passed => {
                regressions.push(format!(
                    "{} {}: recorded pass count fell from {} to {}",
                    key.0, key.1, previous_result.passed, current_result.passed
                ));
            }
            Some(_) => {}
        }
    }

    regressions
}

fn index_results(results: &[ResultEntry]) -> BTreeMap<(String, String, usize), ResultEntry> {
    results
        .iter()
        .map(|result| {
            (
                (result.suite.clone(), result.date.clone(), result.slice),
                result.clone(),
            )
        })
        .collect()
}

fn best_pass_count(results: &[ResultEntry], suite: &str, slice: usize) -> Option<usize> {
    results
        .iter()
        .filter(|result| result.suite == suite && result.slice == slice)
        .map(|result| result.passed)
        .max()
}

fn check_floor(
    violations: &mut Vec<String>,
    results: &[ResultEntry],
    suite: &str,
    field: &str,
    slice: usize,
    floor: usize,
) {
    if let Some(best) = best_pass_count(results, suite, slice)
        && floor < best
    {
        violations.push(vocabulary::render(
            "external_benchmark_floor_below_best",
            &[
                ("suite", suite),
                ("field", field),
                ("floor", &floor.to_string()),
                ("best", &best.to_string()),
                ("slice", &slice.to_string()),
            ],
        ));
    }
}

/// At a fixed slice size each row must clear the best score already recorded.
/// This reconstructs the floor that existed on that date instead of applying
/// the suite's current floor retroactively to older rows.
fn historical_floor_violations(results: &[ResultEntry]) -> Vec<String> {
    let mut grouped: BTreeMap<(String, usize), Vec<&ResultEntry>> = BTreeMap::new();
    for result in results {
        grouped
            .entry((result.suite.clone(), result.slice))
            .or_default()
            .push(result);
    }

    let mut violations = Vec::new();
    for ((suite, _slice), mut rows) in grouped {
        rows.sort_by(|left, right| left.date.cmp(&right.date));
        let mut floor = 0;
        for row in rows {
            if row.passed < floor {
                violations.push(format!(
                    "{} {}: passed={} is below the recorded minimum_pass_count={}",
                    suite, row.date, row.passed, floor
                ));
            }
            floor = floor.max(row.passed);
        }
    }
    violations
}

/// Suites whose last three comparable runs scored the same below the slice ceiling.
///
/// Issue #1085 (D5.2): a ledger that never falls can still stand still, and a
/// green check hides that. The workflow prints these as warnings; a suite that
/// moves or reaches a perfect score leaves the list. Online and offline runs
/// use different source inputs and have independent histories.
#[must_use]
pub fn stagnant(ledger: &Ledger) -> Vec<String> {
    let results = ledger.comparable_results();
    let mut grouped: BTreeMap<(&str, usize, &str), Vec<&ResultEntry>> = BTreeMap::new();
    for result in &results {
        grouped
            .entry((&result.suite, result.slice, &result.mode))
            .or_default()
            .push(result);
    }
    let mut stalls = Vec::new();
    for ((suite, slice, mode), mut rows) in grouped {
        rows.sort_by(|left, right| left.date.cmp(&right.date));
        let Some(start) = rows.len().checked_sub(3) else {
            continue;
        };
        let window = &rows[start..];
        let passed = window[0].passed;
        if passed < slice && window.iter().all(|row| row.passed == passed) {
            let warning = vocabulary::render(
                "external_benchmark_stagnant_suite",
                &[
                    ("suite", suite),
                    ("slice", &slice.to_string()),
                    ("passed", &passed.to_string()),
                    ("first", &window[0].date),
                    ("second", &window[1].date),
                    ("third", &window[2].date),
                ],
            );
            stalls.push(format!("{warning} [{mode}]"));
        }
    }
    stalls
}
