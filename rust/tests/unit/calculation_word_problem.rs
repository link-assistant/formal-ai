use super::allocation_balance_expression;
use crate::external_benchmarks::cases::{BenchmarkCase, Expectation};
use crate::external_benchmarks::grade::grade_case;
use crate::external_benchmarks::manifest::Grading;
use crate::solver::{SolverConfig, UniversalSolver};
use std::path::Path;

#[test]
fn remaining_allocation_uses_the_stated_rate_count_and_outflows() {
    let prompt = "Lena gives each of the crews five crates. \
        She gives 8 crates after breakfast. At noon she hands out 14 crates. \
        How many crates are left to deliver if there are 7 crews?";
    assert_eq!(
        allocation_balance_expression(prompt).as_deref(),
        Some("5 * 7 - 22")
    );
    let solver = UniversalSolver::new(SolverConfig {
        offline: true,
        ..SolverConfig::default()
    });
    let answer = solver.solve(prompt);
    assert_eq!(answer.intent, "calculation", "{}", answer.answer);
    let case = BenchmarkCase {
        id: String::from("remaining-allocation"),
        prompt: prompt.to_owned(),
        expectation: Expectation::Value {
            expected: String::from("13"),
        },
        repository: None,
        tests: None,
    };
    let outcome = grade_case(
        &case,
        Grading::NumericAnswer,
        &answer.answer,
        Path::new("."),
    );
    assert!(outcome.passed, "{}", outcome.detail);

    let unrelated = prompt.replace(
        "At noon she hands out 14 crates",
        "The shelf holds 14 crates",
    );
    assert!(allocation_balance_expression(&unrelated).is_none());
    let negated = prompt.replace("she hands out 14 crates", "she never hands out 14 crates");
    assert!(allocation_balance_expression(&negated).is_none());
    let ambiguous = prompt.replace("7 crews", "7 crews or 10 crews");
    assert!(allocation_balance_expression(&ambiguous).is_none());
}
