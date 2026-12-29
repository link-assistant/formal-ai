//! Regression coverage for the failures and warning-policy gaps in issue #798.

use std::fs;

use super::workflow_fixtures::{ci_surface, desktop_release_workflow};
use crate::ci_gates::staged_release_operations::release_operation_workflow;

fn read(path: &str) -> String {
    fs::read_to_string(format!("{}/../{}", env!("CARGO_MANIFEST_DIR"), path))
        .unwrap_or_else(|error| panic!("{path} must be readable: {error}"))
}

#[test]
fn direct_wasm_rustc_build_rejects_warnings() {
    let build = read("js/wasm-worker/build.sh");

    assert!(
        build.contains("-D warnings"),
        "RUSTFLAGS does not affect a direct rustc invocation; the worker build must deny warnings explicitly"
    );
}

#[test]
fn desktop_release_rejects_rust_warnings_on_every_platform() {
    let workflow = desktop_release_workflow();
    let env = workflow
        .split_once("\nenv:\n")
        .map(|(_, rest)| rest.split_once("\njobs:\n").map_or(rest, |(env, _)| env))
        .expect("desktop release workflow must have a global env block");

    assert!(
        env.contains("RUSTFLAGS: -Dwarnings"),
        "desktop cargo builds must not silently accept compiler warnings"
    );
}

#[test]
fn wasm_only_partial_modules_document_their_intentional_dead_code() {
    let worker = read("js/wasm-worker/src/lib.rs");

    for module in ["language", "arithmetic", "web_engine_core"] {
        let marker = format!("#[allow(dead_code)]\nmod {module};");
        assert!(
            worker.contains(&marker),
            "the partially reused `{module}` module must scope its intentional wasm-only dead-code allowance"
        );
    }
}

#[test]
fn platform_specific_shared_memory_state_is_platform_gated() {
    let shared_memory = read("rust/src/shared_memory.rs");

    assert!(
        shared_memory.contains("#[cfg(unix)]\n        let existed = parent.exists();"),
        "the state used only by the Unix permissions branch must not warn on Windows"
    );
}

#[test]
fn pull_request_ci_runs_the_macos_signing_regression() {
    // Registered as `data/meta/ci-gates/check-desktop-packaging.lino` since
    // issue #991, so the surface CI runs is the workflow plus the registry.
    let workflow = ci_surface();

    assert!(
        workflow.contains("node --test desktop/scripts/adhoc-sign-mac.test.cjs"),
        "the macOS signer regression must run before changes reach the release-only workflow"
    );
}

#[test]
fn pull_request_ci_rejects_an_unsynchronized_cargo_lock() {
    let workflow = ci_surface();

    assert!(
        workflow
            .contains("cargo metadata --manifest-path rust/Cargo.toml --locked --format-version 1"),
        "binary releases must be built only from a synchronized Cargo.lock"
    );
}

#[test]
fn parallel_e2e_jobs_do_not_race_to_save_the_bun_cache() {
    // Issue #1081 moved the agent CLI E2E steps into their own file and
    // left the call behind; `pipeline_workflows()` splices the called
    // workflow back in at the job that calls it, so this still asks
    // "what does the pipeline run?" rather than "what is in this file?".
    let workflow = crate::ci_gates::pipeline_workflows();

    // `lint` owns the shared setup-bun cache write. 617132e7f added a third
    // reader -- the PR native check replays Codex through Bun -- so the
    // contract is named per job rather than as a global count of opt-outs.
    for job in ["test-agent-cli-e2e", "test-e2e-local", "native-type-check"] {
        assert!(
            super::workflow_fixtures::job_block(&workflow, job).contains("no-cache: true"),
            "`{job}` runs in parallel with lint and must leave the shared setup-bun cache write to it"
        );
    }
    let lint = super::workflow_fixtures::job_block(&workflow, "lint");
    assert!(
        lint.contains("uses: ./.github/actions/setup-bun-verified")
            && !lint.contains("no-cache: true"),
        "lint must remain the one job that saves the shared setup-bun cache"
    );
}

#[test]
fn both_release_paths_smoke_test_the_registry_artifact() {
    let workflow = release_operation_workflow();
    let invocation = "scripts/smoke-test-published-crate.sh";

    assert_eq!(
        workflow.matches(invocation).count(),
        2,
        "automatic and manual releases must both execute the published crate"
    );

    let smoke = read("scripts/smoke-test-published-crate.sh");
    for contract in [
        "cargo install formal-ai",
        "--version \"=${version}\"",
        "--locked",
        "--help",
    ] {
        assert!(
            smoke.contains(contract),
            "published-crate smoke test must contain `{contract}`"
        );
    }
}
