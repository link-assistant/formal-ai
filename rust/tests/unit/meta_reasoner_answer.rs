use super::{Knowledge, meta_answer, meta_reason};

#[test]
fn javascript_derivation_respects_an_explicit_python_target() {
    for (language, may_project) in [("Python", false), ("JavaScript", true)] {
        let prompt = format!("Write a {language} function that keeps only the even numbers");
        let result = meta_reason(&prompt, "en", &mut Knowledge::new(), None);
        assert!(result.program.is_some(), "{prompt}");
        assert_eq!(
            meta_answer(&result, true).is_some(),
            may_project,
            "{prompt}"
        );
    }
}
