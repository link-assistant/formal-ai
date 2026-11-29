use crate::external_benchmarks::cases::{BenchmarkCase, Expectation};
use crate::external_benchmarks::grade::{CaseOutcome, grade_case};
use crate::external_benchmarks::manifest::Grading;
use crate::solver::{SolverConfig, UniversalSolver};

fn grade_python(case: &BenchmarkCase, answer: &str) -> CaseOutcome {
    let workspace = std::env::temp_dir().join(format!(
        "formal-ai-coding-composition-{}-{}",
        std::process::id(),
        case.id
    ));
    std::fs::create_dir(&workspace).expect("create a fresh benchmark workspace");
    let outcome = grade_case(case, Grading::PythonAsserts, answer, &workspace);
    std::fs::remove_dir_all(workspace).expect("remove benchmark workspace");
    outcome
}

#[test]
fn typed_fragments_preserve_their_boundary_cases() {
    use crate::coding::fragment_catalog::FragmentCatalog;

    let catalog = FragmentCatalog::bootstrap();
    let examples: [(&str, &[&str], &[&str]); 8] = [
        (
            "aligned_binary_xor",
            &["left", "right"],
            &[
                "assert exercise('00101', '01100') == '01001'",
                "assert exercise('101', '101') == '000'",
                "assert exercise('', '') == ''",
            ],
        ),
        (
            "regex_minimum_word_length",
            &["text", "bound"],
            &[
                "assert exercise('a cat, lion and whale!', 4) == ['lion', 'whale']",
                "assert exercise('a cat, lion and whale!', 3) == ['cat', 'lion', 'and', 'whale']",
                "assert exercise('', 1) == []",
            ],
        ),
        (
            "regex_lowercase_chunks",
            &["text"],
            &[
                "assert exercise('ABCxDEyFz') == ['xDE', 'yF', 'z']",
                "assert exercise('ABC') == []",
                "assert exercise('abc') == ['a', 'b', 'c']",
            ],
        ),
        (
            "rotation_period",
            &["text"],
            &[
                "assert exercise('pqpqpq') == 2",
                "assert exercise('pqprpq') == 6",
                "assert exercise('') == 0",
            ],
        ),
        (
            "substring_filter",
            &["items", "needle"],
            &[
                "assert exercise(['pear', 'plum', 'plum'], 'lu') == ['plum', 'plum']",
                "assert exercise(['', 'a', 'a'], '') == ['', 'a', 'a']",
                "assert exercise(['aa', 'A'], 'A') == ['A']",
            ],
        ),
        (
            "has_negative_prefix_sum",
            &["items"],
            &[
                "assert exercise([3, -4, 8]) is True",
                "assert exercise([4, -4, 1, -1]) is False",
                "assert exercise([]) is False",
            ],
        ),
        (
            "split_balanced_parentheses",
            &["items"],
            &[
                "assert exercise('( () ) ()()') == ['(())', '()', '()']",
                "assert exercise('(()(()))') == ['(()(()))']",
                "assert exercise('  \\n') == []",
            ],
        ),
        (
            "group_nesting_depths",
            &["items"],
            &[
                "assert exercise('(()(()))\t(()) ()') == [3, 2, 1]",
                "assert exercise('()(())') == [2]",
                "assert exercise('') == []",
            ],
        ),
    ];
    for (id, parameters, assertions) in examples {
        let arguments: Vec<_> = parameters.iter().map(|name| (*name).to_owned()).collect();
        let expression = catalog
            .render(id, "python", &arguments)
            .expect("typed fragment has a Python realization");
        let source = format!(
            "```python\ndef exercise({}):\n    return {expression}\n```",
            parameters.join(", ")
        );
        let case = BenchmarkCase {
            id: id.to_owned(),
            prompt: String::new(),
            expectation: Expectation::PythonAsserts {
                setup: String::new(),
                asserts: assertions.iter().map(|line| (*line).to_owned()).collect(),
            },
            repository: None,
            tests: None,
        };
        let outcome = grade_python(&case, &source);
        assert!(outcome.passed, "{id}: {}\n{source}", outcome.detail);
    }
}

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
    let outcome = grade_python(&case, &answer.answer);
    assert!(outcome.passed, "{}\n{}", outcome.detail, answer.answer);
}
