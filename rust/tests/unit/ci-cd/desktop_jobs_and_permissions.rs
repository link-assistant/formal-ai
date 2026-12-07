//! Regression coverage for the complete CI diagnostic audit in issue #730.

use std::{fs, process::Command};

fn workflow(name: &str) -> String {
    fs::read_to_string(format!(
        "{}/../.github/workflows/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|error| panic!("failed to read {name}: {error}"))
}

#[test]
fn every_desktop_job_has_a_bounded_runtime_and_least_privilege() {
    let desktop = workflow("desktop-release.yml");
    assert!(
        desktop.contains("permissions:\n  contents: read"),
        "workflow default must be read-only"
    );
    assert!(
        !desktop
            .split("\njobs:\n")
            .next()
            .unwrap()
            .contains("\nconcurrency:\n")
    );
    for (job, next) in [
        ("resolve", "build"),
        ("build", "vscode"),
        ("vscode", "finalize"),
    ] {
        let body = desktop
            .split(&format!("  {job}:\n"))
            .nth(1)
            .and_then(|tail| tail.split(&format!("\n  {next}:\n")).next())
            .unwrap_or_else(|| panic!("missing {job} job"));
        assert!(body.contains("timeout-minutes:"), "{job} has no timeout");
        assert!(
            body.contains("    permissions:\n"),
            "{job} inherits broad permissions"
        );
    }
    let finalize = desktop.split("  finalize:\n").nth(1).expect("finalize job");
    assert!(finalize.contains("timeout-minutes:"));
    assert!(finalize.contains("    permissions:\n      actions: write\n      contents: write"));
}

#[test]
fn desktop_build_budget_covers_the_measured_windows_arm64_path() {
    let desktop = workflow("desktop-release.yml");
    let build = desktop
        .split("  build:\n")
        .nth(1)
        .and_then(|tail| tail.split("\n  cli:\n").next())
        .expect("desktop build job");

    // Native source-verified producers now own compilation separately. The
    // packaging job reuses those verified binaries: all six actual jobs passed
    // run 37914168811, with a maximum 1264 seconds, within the current 30-minute
    // contract. Keep every target bounded and covered by the actual matrix.
    assert!(build.contains("needs: [resolve, native-source, native]"));
    assert!(
        build.contains("    timeout-minutes: ${{ matrix.capmin }}\n"),
        "the desktop build job must stay bounded by its matrix cap"
    );

    let mut seen = 0;
    for entry in build.lines().filter(|line| line.contains("capmin:")) {
        let label = entry
            .split("label: \"")
            .nth(1)
            .and_then(|tail| tail.split('"').next())
            .unwrap_or_else(|| panic!("matrix entry without a label: {entry}"));
        let capmin: u32 = entry
            .split("capmin:")
            .nth(1)
            .map(|tail| tail.trim_start().trim_end_matches([' ', '}']).trim())
            .and_then(|value| value.parse().ok())
            .unwrap_or_else(|| panic!("matrix entry without a numeric capmin: {entry}"));
        let expected = 30;
        assert_eq!(
            capmin, expected,
            "{label} must preserve the measured source-verified packaging deadline"
        );
        seen += 1;
    }
    assert_eq!(seen, 6, "every packaged target must carry an explicit cap");
}

#[test]
fn main_pipeline_defaults_to_read_only_permissions() {
    let release = workflow("release.yml");
    assert!(
        release.contains("permissions:\n  contents: read"),
        "ordinary CI jobs must not inherit repository write permissions"
    );
    assert!(
        !release
            .split("\njobs:\n")
            .next()
            .unwrap()
            .contains("\nconcurrency:\n")
    );
}

#[test]
fn reviewed_dependency_warnings_are_narrowly_classified() {
    let root = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
    let script = format!("{root}/scripts/install-node-dependencies.sh");
    let contents = fs::read_to_string(&script).expect("npm classifier");

    for report in [
        "electron-builder/issues/10016",
        "isaacs/node-glob/issues/644",
    ] {
        assert!(contents.contains(report));
    }
    assert!(!contents.contains("vscode-vsce/issues/1290"));
    assert!(!contents.contains("--loglevel=error"));
    assert!(contents.contains("Unexpected npm stderr"));

    let desktop = workflow("desktop-release.yml");
    assert_eq!(
        desktop
            .matches("scripts/install-node-dependencies.sh")
            .count(),
        // Two install steps, the pull_request path filter (issue #808),
        // and the trusted installer capture before selected-source checkout.
        4
    );
    assert!(desktop.contains(r#"cp desktop/scripts/prefetch-windows-packaging.mjs desktop/scripts/prefetch-builder-toolsets.mjs scripts/install-node-dependencies.sh "$protocol_dir/""#));
    assert!(desktop.contains(r#"INSTALL_NODE_DEPENDENCIES_MODE: "${{ matrix.label == 'windows-arm64' && 'ci' || 'install' }}""#));
    assert!(desktop.contains(r#"run: if [ "${{ matrix.label }}" = windows-arm64 ]; then bash "$FORMAL_AI_NATIVE_PROTOCOL_DIR/install-node-dependencies.sh" "$GITHUB_WORKSPACE/desktop"; else scripts/install-node-dependencies.sh desktop; fi"#));
    // The upstream deprecations that used to be suppressed step by step are
    // no longer reached at all, so the suppressions are gone and deprecations
    // are fatal instead. Issue #1580 (f400d7ab2) moved artifact downloads onto
    // the workflow-owned adapter, which skips the extraction that emitted
    // DEP0005 (actions/download-artifact#484); f8718c44e replaced
    // actions/deploy-pages, whose punycode use emitted DEP0040 (#434).
    assert!(!desktop.contains("--disable-warning=DEP0005"));
    let adapter = fs::read_to_string(format!(
        "{root}/.github/actions/download-artifact/action.yml"
    ))
    .expect("artifact download adapter");
    assert!(adapter.contains("skip-decompress: true"));
    assert!(adapter.contains("--throw-deprecation"));
    assert!(!adapter.contains("DEP0005"));

    let release = workflow("release.yml");
    assert!(!release.contains("--disable-warning=DEP0040"));
    assert!(release.contains("uses: ./.formal-ai-pages-protocol/.github/actions/deploy-pages"));
    assert!(release.contains("NODE_OPTIONS: --throw-deprecation"));

    let syntax = Command::new("bash").arg("-n").arg(script).status().unwrap();
    assert!(syntax.success());
}

#[test]
fn real_agent_cli_run_authored_the_requested_evidence_without_filing_an_issue() {
    let root = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
    let finding = fs::read_to_string(format!(
        "{root}/docs/case-studies/issue-730/agent-authored-finding.md"
    ))
    .expect("Agent CLI authored finding");
    assert_eq!(
        finding,
        "Attest release artifacts by path and keep checksum manifests portable"
    );

    let stream = fs::read_to_string(format!(
        "{root}/docs/case-studies/issue-730/agent-cli-final.jsonl"
    ))
    .expect("real Agent CLI stream");
    assert!(stream.contains("Completed the general change request"));
    assert!(stream.contains("agent-authored-finding.md"));
    assert!(!stream.contains("gh issue create"));

    // Issue #1081 moved these steps into `.github/workflows/agent-cli-e2e.yml`
    // and left the call in `release.yml`. The question here is whether CI still
    // runs the prompt, not which file holds it, so read the spliced surface.
    let release = crate::ci_gates::pipeline_workflows();
    assert!(release.contains("existing issue reference does not file a duplicate"));
    assert!(release.contains("For existing issue-730, create file issue-730-finding.md"));
    assert!(release.contains("EXPECT_TEXT: provenance paths are portable"));
}
