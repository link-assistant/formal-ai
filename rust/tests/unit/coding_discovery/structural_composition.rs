use formal_ai::coding_task_spec::{ArtifactShape, CodingTaskSpec, Example, Parameter};
use formal_ai::composition::{VerifiedDraft, compose};
use formal_ai::concept_discovery::{
    ConceptMap, ConceptRequirement, StructuralMeaning, structural_meanings, structures_for,
};
use formal_ai::needs::NeedState;

fn task(
    name: &str,
    parameters: &[&str],
    requirement: &str,
    examples: &[(&[&str], &str)],
) -> CodingTaskSpec {
    CodingTaskSpec {
        language: "python".to_owned(),
        artifact_shape: ArtifactShape::Function,
        callable_binding_origin: formal_ai::coding_task_spec::CallableBindingOrigin::Declared {
            signature: String::new(),
        },
        name: name.to_owned(),
        parameters: parameters
            .iter()
            .map(|name| Parameter {
                name: (*name).to_owned(),
                annotation: None,
            })
            .collect(),
        return_annotation: None,
        imports: Vec::new(),
        requirement_sentences: vec![requirement.to_owned()],
        examples: examples
            .iter()
            .map(|(arguments, expected)| Example {
                arguments: arguments.iter().map(|value| (*value).to_owned()).collect(),
                expected: (*expected).to_owned(),
            })
            .collect(),
        expected_stdout: None,
        prose_language: "en".to_owned(),
    }
}

fn concepts(ids: &[&str]) -> ConceptMap {
    let registry = structural_meanings();
    let structures = ids
        .iter()
        .map(|id| {
            registry
                .iter()
                .find(|meaning| meaning.id == *id)
                .cloned()
                .unwrap_or_else(|| StructuralMeaning {
                    id: (*id).to_owned(),
                    idiom: String::new(),
                    grounding: String::new(),
                })
        })
        .collect();
    ConceptMap {
        needs: vec![ConceptRequirement::new(
            "held-out structural requirement",
            "en",
            NeedState::Satisfied,
            structures,
            Vec::new(),
        )],
        evidence: Vec::new(),
    }
}

fn selected(
    ids: &[&str],
    name: &str,
    parameters: &[&str],
    requirement: &str,
    examples: &[(&[&str], &str)],
) -> VerifiedDraft {
    let outcome = compose(
        &task(name, parameters, requirement, examples),
        &concepts(ids),
    );
    let selected = outcome
        .selected
        .unwrap_or_else(|| panic!("no draft passed for {name}: {:#?}", outcome.attempts));
    assert!(
        selected
            .source_urls
            .iter()
            .all(|url| url.starts_with("https://")),
        "{selected:#?}"
    );
    assert!(
        selected.composition.starts_with("typed_search("),
        "the held-out corpus must be produced by typed fragment search, not a legacy shape generator: {selected:#?}"
    );
    selected
}

#[test]
fn rotation_period_remains_discoverable_in_all_supported_prose_languages() {
    for (language, phrase) in [
        ("en", "smallest rotation period"), // English
        ("ru", "наименьший период вращения"),
        ("hi", "न्यूनतम घुमावों की संख्या"),
        ("zh", "最小旋转周期"),
        ("es", "periodo de rotación mínimo"), // Spanish
    ] {
        let structures = structures_for(phrase);
        let rotation = structures
            .iter()
            .find(|structure| structure.id == "rotation_period")
            .unwrap_or_else(|| panic!("missing rotation period meaning in {language}"));
        assert!(rotation.idiom.is_empty(), "unexpected answer in {language}");
    }
}

#[test]
fn rotation_period_absorbs_reduction_cues_in_its_name() {
    for phrase in [
        "return the smallest rotation period",
        "return the minimum number of rotations",
        "smallest rotation period smallest rotation period",
        "наименьший период вращения",
        "最小旋转周期",
    ] {
        let structures = structures_for(phrase);
        assert!(
            structures.iter().any(|item| item.id == "rotation_period"),
            "{phrase}"
        );
        assert!(
            !structures
                .iter()
                .any(|item| matches!(item.id.as_str(), "reduce_min" | "reduce_count")),
            "{phrase}"
        );
    }
    for (phrase, reduction) in [
        (
            "return the smallest rotation period and the smallest item",
            "reduce_min",
        ),
        ("最小旋转周期和数组最小的项", "reduce_min"),
        (
            "return the minimum number of rotations and count the matching items",
            "reduce_count",
        ),
    ] {
        assert!(
            structures_for(phrase)
                .iter()
                .any(|item| item.id == reduction),
            "{phrase}"
        );
    }
}

#[test]
fn boolean_fallback_removes_only_a_redundant_branch() {
    for phrase in [
        "return true when any item matches otherwise return false",
        "верни истину если есть совпадение иначе верни ложь",
        "सत्य लौटाएँ यदि कोई परिणाम मिले अन्यथा असत्य लौटाएँ",
        "有匹配项时 返回真 否则返回假",
        "有匹配项时返回真否则返回假",
        "devuelve verdadero si hay una coincidencia de lo contrario devuelve falso",
    ] {
        assert!(
            !structures_for(phrase)
                .iter()
                .any(|structure| structure.id == "conditional_expression"),
            "{phrase}"
        );
    }
    for phrase in [
        "return true when any item matches otherwise return 3",
        "return false when any item matches otherwise return true",
        "有匹配项时返回假否则返回真",
        "return true when any item matches otherwise raise an error otherwise return false",
    ] {
        assert!(
            structures_for(phrase)
                .iter()
                .any(|structure| structure.id == "conditional_expression"),
            "{phrase}"
        );
    }
}

#[test]
fn held_out_arithmetic_scan_and_geometry_schemas_execute() {
    selected(
        &["arithmetic_fractional_part"],
        "remainder_below_one",
        &["quantity"],
        "Return the fractional remainder.",
        &[(&["8.625"], "0.625")],
    );
    selected(
        &["reduce_mean", "absolute_deviation"],
        "average_distance_from_center",
        &["samples"],
        "Average the absolute distance from the mean.",
        &[(&["[1, 2, 6]"], "2.0")],
    );
    selected(
        &["running_prefix", "prefix_negative", "quantifier_any"],
        "ever_crosses_floor",
        &["changes"],
        "Whether any running total falls below zero.",
        &[
            (&["[3, -1, -5]"], "True"),
            (&["[2, 1, 4]"], "False"),
            (&["[0.5, -1.5, 2]"], "True"),
            (&["[]"], "False"),
        ],
    );
    let geometry = selected(
        &["geometric_measure"],
        "half_product_measure",
        &["base", "height"],
        "Calculate a geometric area from its dimensions.",
        &[(&["6", "5"], "15.0"), (&["4", "3"], "6.0")],
    );
    assert!(geometry.source.contains('/') && geometry.source.contains('*'));
}

#[test]
fn held_out_sequence_and_symmetry_schemas_execute() {
    selected(
        &["interpose_each"],
        "weave_marker",
        &["values", "marker"],
        "Place the marker between consecutive values.",
        &[(&["[3, 5, 8]", "0"], "[3, 0, 5, 0, 8]")],
    );
    selected(
        &["balanced_delimiter_groups"],
        "partition_balanced_runs",
        &["symbols"],
        "Separate adjacent balanced groups.",
        &[(&["'(())()'"], "['(())', '()']")],
    );
    selected(
        &["group_max_nesting"],
        "depth_per_run",
        &["runs"],
        "Return maximum nesting for each group.",
        &[(&["'(()) ()'"], "[2, 1]")],
    );
    selected(
        &["prefix_enumeration"],
        "growing_leading_slices",
        &["word"],
        "List all prefixes from shortest to longest.",
        &[(&["'wxyz'"], "['w', 'wx', 'wxy', 'wxyz']")],
    );
    selected(
        &["zero_based_range", "stringify_each", "join_with_space"],
        "render_counter_line",
        &["limit"],
        "Create a space-delimited string starting at zero.",
        &[(&["3"], "'0 1 2 3'")],
    );
    selected(
        &["palindrome_extension"],
        "finish_mirror_word",
        &["text"],
        "Append the minimum suffix needed for the shortest palindrome.",
        &[(&["'race'"], "'racecar'")],
    );
    selected(
        &["stable_longest"],
        "first_widest_label",
        &["labels"],
        "Return the longest one, preserving the first tie.",
        &[(&["['aa', 'bbbb', 'cccc']"], "'bbbb'")],
    );
}

#[test]
fn held_out_relation_ordering_and_pattern_schemas_execute() {
    selected(
        &["bounded_top"],
        "greatest_sample",
        &["samples", "amount"],
        "Select the requested number of largest items.",
        &[(&["[7, 1, 9, 3]", "2"], "[9, 7]")],
    );
    selected(
        &["bounded_bottom"],
        "least_sample",
        &["samples", "amount"],
        "Select the requested number of smallest items.",
        &[(&["[7, 1, 9, 3]", "3"], "[1, 3, 7]")],
    );
    selected(
        &["power_square_each"],
        "second_powers",
        &["values"],
        "Square each member.",
        &[(&["[-3, 0, 4]"], "[9, 0, 16]")],
    );
    selected(
        &["keyed_sum_order"],
        "rank_rows_by_total",
        &["rows"],
        "Sort rows in ascending order by row sum.",
        &[(&["[[4, 1], [-2, 1], [3, 0]]"], "[[-2, 1], [3, 0], [4, 1]]")],
    );
    selected(
        &["frequency_rank"],
        "two_frequent_tokens",
        &["tokens"],
        "Return the most common tokens.",
        &[
            (&["['z', 'a', 'z', 'b', 'a', 'z']"], "[('z', 3), ('a', 2)]"),
            (
                &["['a,b', 'm', 'n', \"a,b\", 'm']"],
                "[('a,b', 2), ('m', 2)]",
            ),
            (&["['a']"], "[('a', 1)]"),
            (&["[]"], "[]"),
        ],
    );
}

#[test]
fn declared_tokens_supply_values_and_order_to_typed_search() {
    let legend = selected(
        &["explicit_value_mapping"],
        "decode_pulses",
        &["pulses"],
        "Apply the following legend: 'p' - lasts five beats, 'p|' - lasts two beats, '.|' - lasts four beats.",
        &[
            (&["'p| p .| p|'"], "[2, 5, 4, 2]"),
            (&["'.| p'"], "[4, 5]"),
            (&["''"], "[]"),
        ],
    );
    assert!(legend.source.contains(".split()"), "{legend:#?}");

    let mut ordered = task(
        "order_labels",
        &["labels"],
        "Labels range from 'copper' to 'blue'.",
        &[
            (&["'blue amber copper amber'"], "'copper amber amber blue'"),
            (&["'blue copper'"], "'copper blue'"),
            (&["''"], "''"),
        ],
    );
    ordered
        .requirement_sentences
        .push("Valid choices are 'copper', 'amber' and 'blue'.".to_owned());
    let sorted = compose(&ordered, &concepts(&["explicit_ordering"]))
        .selected
        .expect("the explicit choice list provides a verified key");
    assert!(sorted.source.contains(".__getitem__"), "{sorted:#?}");
}

#[test]
fn directly_bound_operations_survive_incidental_structure_competition() {
    let regex = selected(
        &["regex_minimum_word_length", "filter_only", "quantifier_all"],
        "long_words",
        &["text"],
        "Extract all words at least 8 characters long using regex.",
        &[
            (&["'overcast, tea; evermore!'"], "['overcast', 'evermore']"),
            (&["'jalapeño and blueberry'"], "['jalapeño', 'blueberry']"),
            (&["'short words'"], "[]"),
        ],
    );
    assert!(regex.composition.contains("regex_minimum_word_length"));

    let frequency = selected(
        &["frequency_rank", "set_intersection", "reduce_count"],
        "common_labels",
        &["labels"],
        "Return the most common labels in order of frequency.",
        &[
            (
                &["['a', 'b', 'c', 'd', 'c', 'c', 'a']"],
                "[('c', 3), ('a', 2), ('b', 1)]",
            ),
            (
                &["['z', 'x', 'a,b', 'y', \"a,b\", 'x']"],
                "[('x', 2), ('a,b', 2), ('z', 1)]",
            ),
            (&["['q']"], "[('q', 1)]"),
            (&["[]"], "[]"),
        ],
    );
    assert!(frequency.composition.contains("frequency_rank"));
}

#[test]
fn held_out_numeric_and_labeled_contracts_execute() {
    selected(
        &["grid_minimum_cost_path"],
        "minimum_travel_cost",
        &["grid", "row", "column"],
        "Return the minimum cost over right, down and diagonal steps.",
        &[
            (&["[[8, 2, 3]]", "0", "2"], "13"),
            (&["[[8], [2], [3]]", "2", "0"], "13"),
            (&["[[8, 7], [6, 3]]", "1", "1"], "11"),
        ],
    );
    selected(
        &["triangular-prism-volume"],
        "prism_measure",
        &["base", "height", "length"],
        "Return the volume of a triangular prism.",
        &[(&["3", "4", "5"], "30.0"), (&["2", "6", "7"], "42.0")],
    );
    selected(
        &["woodall"],
        "is_published_sequence_member",
        &["number"],
        "Test whether the input is a Woodall number.",
        &[
            (&["1"], "True"),
            (&["2047"], "True"),
            (&["2045"], "False"),
            (&["0"], "False"),
        ],
    );
    selected(
        &["regex_lowercase_underscore"],
        "classify_symbol",
        &["text"],
        "Label strings consisting of lowercase letters joined with an underscore.",
        &[
            (&["'red_blue'"], "'accepted'"),
            (&["'reD_blue'"], "'rejected'"),
            (&["'red__blue'"], "'rejected'"),
            (&["'x_y'"], "'accepted'"),
        ],
    );
}

#[test]
fn held_out_filter_predicate_and_string_window_schemas_execute() {
    selected(
        &["exclude_membership"],
        "drop_forbidden_symbols",
        &["text", "forbidden"],
        "Exclude characters appearing in the second collection.",
        &[(&["'stargazer'", "'az'"], "'strger'")],
    );
    selected(
        &["duplicate_exists"],
        "has_repeated_member",
        &["values"],
        "Whether the collection contains duplicates.",
        &[(&["[4, 1, 4]"], "True"), (&["[4, 1, 9]"], "False")],
    );
    selected(
        &["one_bit_difference"],
        "single_toggle_apart",
        &["left", "right"],
        "Whether two integers have one bit difference.",
        &[(&["8", "12"], "True"), (&["8", "14"], "False")],
    );
    selected(
        &["remove_boundary_occurrences"],
        "trim_outer_matches",
        &["text", "symbol"],
        "Remove the first and last occurrence of the symbol.",
        &[(&["'abracadabra'", "'a'"], "'bracadabr'")],
    );
    let rotation = structures_for("return the smallest rotation period");
    let rotation_ids: Vec<_> = rotation
        .iter()
        .map(|structure| structure.id.as_str())
        .collect();
    selected(
        &rotation_ids,
        "cyclic_repeat_span",
        &["text"],
        "Return the smallest rotation period.",
        &[
            (&["'xyxyxy'"], "2"),
            (&["'pqpqpq'"], "2"),
            (&["'pqprpq'"], "6"),
            (&["''"], "0"),
        ],
    );
}
