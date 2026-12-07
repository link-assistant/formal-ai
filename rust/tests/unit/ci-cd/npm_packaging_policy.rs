//! The npm packaging policy runs in both main and focused pull-request CI.

use super::workflow_fixtures::{repository_file, workflow_files};
use std::process::Command;

#[test]
fn reviewed_dependency_warnings_are_narrowly_classified() {
    let script = "scripts/install-node-dependencies.sh";
    let contents = repository_file(script);

    for report in ["electron-builder/issues/10016", "node-glob/issues/644"] {
        assert!(contents.contains(report));
    }
    assert!(!contents.contains("vscode-vsce/issues/1290"));
    assert!(contents.contains(
        r#"if [[ "${INSTALL_NODE_DEPENDENCIES_WINDOWS_ARM_PACKAGING:-0}" == "1" && ! -f "$directory/scripts/check-package-dependencies.mjs" ]]; then"#
    ));
    assert!(!contents.contains("--loglevel=error"));
    assert!(contents.contains("Unexpected npm stderr"));

    let desktop = repository_file(".github/workflows/desktop-release.yml");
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
    assert!(desktop.contains(r#"INSTALL_NODE_DEPENDENCIES_WINDOWS_ARM_PACKAGING: "${{ matrix.label == 'windows-arm64' && '1' || '0' }}""#));
    assert!(desktop.contains(r#"run: if [ "${{ matrix.label }}" = windows-arm64 ]; then bash "$FORMAL_AI_NATIVE_PROTOCOL_DIR/install-node-dependencies.sh" "$GITHUB_WORKSPACE/desktop"; else scripts/install-node-dependencies.sh desktop; fi"#));
    // The upstream deprecations that used to be suppressed step by step are
    // no longer reached at all, so the suppressions are gone and deprecations
    // are fatal instead. Issue #1580 (f400d7ab2) moved artifact downloads onto
    // the workflow-owned adapter, which skips the extraction that emitted
    // DEP0005 (actions/download-artifact#484); f8718c44e replaced
    // actions/deploy-pages, whose punycode use emitted DEP0040 (#434).
    assert!(!desktop.contains("--disable-warning=DEP0005"));
    let adapter = repository_file(".github/actions/download-artifact/action.yml");
    assert!(adapter.contains("skip-decompress: true"));
    assert!(adapter.contains("--throw-deprecation"));
    assert!(!adapter.contains("DEP0005"));

    let release = repository_file(".github/workflows/release.yml");
    assert!(!release.contains("--disable-warning=DEP0040"));
    assert!(release.contains("uses: ./.formal-ai-pages-protocol/.github/actions/deploy-pages"));
    assert!(release.contains("NODE_OPTIONS: --throw-deprecation"));

    let syntax = Command::new("bash")
        .arg("-n")
        .arg(script)
        .current_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/.."))
        .status()
        .unwrap();
    assert!(syntax.success());
}

fn locked_package_name<'a>(location: &'a str, entry: &'a serde_json::Value) -> Option<&'a str> {
    location
        .rsplit_once("node_modules/")
        .map(|(_, directory)| entry["name"].as_str().unwrap_or(directory))
}

/// npm's advisory is a preview of an enforced check: "A future release will
/// block unreviewed install scripts." Check the review list against the
/// package lock so that a newly added script requires a review and a removed
/// dependency no longer carries permission. Only the captured Windows ARM
/// installer must share its workspace path with the prefetch step.
#[test]
fn every_installed_node_project_records_its_install_scripts_by_name() {
    let mut projects: Vec<String> = Vec::new();
    for (workflow_name, workflow) in workflow_files() {
        let mut bound_projects = Vec::new();
        let mut captured_projects = Vec::new();
        for line in workflow.lines() {
            let line = line.trim();
            let body = line.strip_prefix("run: ").unwrap_or(line);
            for command in body.split(';') {
                let command = command.trim();
                let command = command
                    .strip_prefix("then ")
                    .or_else(|| command.strip_prefix("else "))
                    .unwrap_or(command);
                let mut words = command.split_whitespace();
                let executable = words.next().unwrap_or("");
                let script = match executable {
                    "bash" | "node" => words.next().unwrap_or(""),
                    _ => executable,
                }
                .trim_matches('"');
                let captured_installer =
                    script == "$FORMAL_AI_NATIVE_PROTOCOL_DIR/install-node-dependencies.sh";
                let installer = script.ends_with("/install-node-dependencies.sh");
                let binding =
                    executable == "node" && script.ends_with("/prefetch-windows-packaging.mjs");
                if !installer && !binding {
                    continue;
                }
                let argument = words.next().expect("project argument");
                assert_eq!(argument.starts_with('"'), argument.ends_with('"'));
                let directory = argument.trim_matches('"');
                let project = directory
                    .strip_prefix("$GITHUB_WORKSPACE/")
                    .unwrap_or(directory);
                assert!(!project.is_empty() && !project.starts_with('$'));
                if binding || captured_installer {
                    assert!(
                        directory.starts_with("$GITHUB_WORKSPACE/"),
                        "{workflow_name}: Windows ARM packaging must bind {project} \
                         to the verified workspace"
                    );
                }
                if binding {
                    bound_projects.push(project.to_string());
                    continue;
                }
                if captured_installer {
                    captured_projects.push(project.to_string());
                }
                if !projects.iter().any(|seen| seen == project) {
                    projects.push(project.to_string());
                }
            }
        }
        for project in captured_projects {
            assert!(
                bound_projects.contains(&project),
                "{workflow_name}: the captured installer for {project} needs a prefetch binding"
            );
        }
    }
    projects.sort();
    assert_eq!(
        projects,
        vec!["desktop".to_string(), "vscode".to_string()],
        "the projects installed through the classifier changed; the review \
         record below has to follow them"
    );
    // The third npm project, `tests/e2e`, installs with plain `npm ci` under
    // node 24 (npm 11) and reported no pending install scripts at all
    // (`npm approve-scripts --allow-scripts-pending --json` -> `[]`), so it has
    // nothing to record and is intentionally absent from this list.

    for project in projects {
        let manifest: serde_json::Value =
            serde_json::from_str(&repository_file(&format!("{project}/package.json")))
                .unwrap_or_else(|error| panic!("{project}/package.json must parse: {error}"));
        let lock: serde_json::Value =
            serde_json::from_str(&repository_file(&format!("{project}/package-lock.json")))
                .unwrap_or_else(|error| panic!("{project}/package-lock.json must parse: {error}"));
        let locked_packages = lock["packages"]
            .as_object()
            .unwrap_or_else(|| panic!("{project}/package-lock.json must list locked packages"));
        let allow_scripts = manifest
            .get("allowScripts")
            .and_then(serde_json::Value::as_object)
            .unwrap_or_else(|| {
                panic!(
                    "{project}/package.json must declare an `allowScripts` object recording \
                     which dependencies may run install scripts (issue #1017); write it with \
                     `npm --prefix {project} approve-scripts --no-allow-scripts-pin <package>`"
                )
            });
        assert!(
            !allow_scripts.is_empty(),
            "{project} installs packages with install scripts, so the record cannot be empty"
        );
        for (package, decision) in allow_scripts {
            assert_eq!(
                decision,
                &serde_json::Value::Bool(true),
                "{project}/package.json pins `{package}` to {decision}; a version range here \
                 unreviews itself the moment the dependency floats, which is issue #796 \
                 rewritten as a supply-chain gate -- record the name only"
            );
            assert!(
                !package.trim_start_matches('@').contains('@'),
                "{package} carries a version; `allowScripts` keys are package names"
            );
            assert!(
                locked_packages.iter().any(|(location, entry)| {
                    locked_package_name(location, entry) == Some(package.as_str())
                }),
                "{project}/package.json reviews {package}, which is absent from its lock"
            );
        }
        for (location, entry) in locked_packages {
            let package = locked_package_name(location, entry);
            // The extension lock omits hasInstallScript for better-sqlite3.
            if entry["hasInstallScript"].as_bool() == Some(true)
                || package == Some("better-sqlite3")
            {
                let package = package
                    .unwrap_or_else(|| panic!("unexpected locked install script at {location}"));
                assert_eq!(
                    allow_scripts.get(package),
                    Some(&serde_json::Value::Bool(true)),
                    "{project} has an unreviewed install script for {package}"
                );
            }
        }
    }
}
