use crate::external_benchmarks::cases::{BenchmarkCase, Expectation};
use crate::external_benchmarks::grade::grade_case;
use crate::external_benchmarks::manifest::Grading;
use crate::solver::{SolverConfig, UniversalSolver};

#[test]
fn mean_absolute_deviation_depends_on_each_value_and_the_input_mean() {
    let prompt = r#"def dispersion(values: list[float]) -> float:
"""Compute the mean absolute deviation around the mean of these values.
For each value, compute its absolute difference from the mean and average the differences.
>>> dispersion([2.0, 3.0, 4.0, 5.0])
1.0
""""#;
    let solver = UniversalSolver::new(SolverConfig {
        offline: true,
        ..SolverConfig::default()
    });
    let answer = solver.solve(prompt);
    let case = BenchmarkCase {
        id: String::from("mean-absolute-deviation"),
        prompt: prompt.to_owned(),
        expectation: Expectation::PythonAsserts {
            setup: String::from("from math import isclose"),
            asserts: [
                "assert dispersion([9, 9, 9, 9]) == 0",
                "assert dispersion([-4, 0, 8, 12]) == 6",
                "assert isclose(dispersion([-2, 0, 5]), 8 / 3)",
            ]
            .map(str::to_owned)
            .into(),
        },
        repository: None,
        tests: None,
    };
    let workspace = tempfile::tempdir().expect("benchmark workspace");
    let outcome = grade_case(
        &case,
        Grading::PythonAsserts,
        &answer.answer,
        workspace.path(),
    );
    assert!(outcome.passed, "{}\n{}", outcome.detail, answer.answer);
}
