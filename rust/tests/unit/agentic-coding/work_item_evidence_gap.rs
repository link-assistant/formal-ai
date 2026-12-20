//! Issue #1483: a completed evidence collection names the narrowest gap it
//! leaves; a work item that links only related pages names each as unresolved.
use super::super::planner::AgenticPlan;
use super::super::tool_result::complete_owned_source_read_frame;
use super::{evidence_gap, plan_work_item_evidence, requested_interfaces};
use crate::protocol::{ChatMessage, ToolCall};
use serde_json::{Value, json};

fn requirement(text: &str) -> Value {
    json!({ "text": text })
}

fn complete(path: &str) -> Value {
    json!({ "path": path, "complete": true })
}

#[test]
fn call_shaped_identifiers_in_requirements_are_requested_interfaces() {
    let requirements = [
        requirement("Proposed addition: assessContext(evidence) and same_meaning(a, b)."),
        requirement("Keep assessContext(evidence) stable; Math.max(a) is a member call."),
    ];
    assert_eq!(
        requested_interfaces(&requirements),
        vec!["assessContext".to_owned(), "same_meaning".to_owned()]
    );
}

#[test]
fn an_interface_no_read_source_defines_is_the_named_gap() {
    let requirements = [requirement("Add assessContext(evidence) to js/rules.mjs.")];
    let sources = ["export function aggregate(evidence) { return evidence; }".to_owned()];
    let gap = evidence_gap(&requirements, &[complete("js/rules.mjs")], &sources);
    assert_eq!(
        gap,
        Some((
            "RequestedInterfaceAbsent",
            vec!["create-interface:assessContext".to_owned()]
        ))
    );
}

#[test]
fn a_defined_interface_leaves_the_named_files_without_a_change_recipe() {
    let requirements = [requirement(
        "Change rules.mjs so aggregate(evidence) keeps provenance.",
    )];
    let sources = ["export function aggregate(evidence) { return evidence; }".to_owned()];
    let observations = [complete("js/rules.mjs"), complete("js/other.mjs")];
    assert_eq!(
        evidence_gap(&requirements, &observations, &sources),
        Some((
            "NoChangeRecipe",
            vec!["change-recipe-unavailable:js/rules.mjs".to_owned()]
        ))
    );
    assert_eq!(evidence_gap(&requirements, &[], &sources), None);
}

#[test]
fn a_work_item_linking_only_related_pages_names_each_as_unresolved() {
    let task = "Organize the blockers.\n\nSee https://github.com/example/other/issues/1 and https://github.com/example/tool.";
    let messages = vec![ChatMessage::user(task)];
    let mut result = None;
    let plan = plan_work_item_evidence(
        task,
        &messages,
        &["read", "write"],
        "https://github.com/example/project/issues/9",
        None,
        &mut result,
    );
    let Some(AgenticPlan::Final(answer)) = plan else {
        panic!("a related-only work item ends with a final report");
    };
    let record = crate::agentic_coding::work_item_report::reported_work_item_record(&answer)
        .expect("a work-item final keeps its record");
    assert_eq!(record["reason"], json!("RelatedEvidenceUnread"));
    let rows = record["unresolved"]
        .as_array()
        .expect("unresolved rows")
        .iter()
        .map(|row| {
            (
                row["reference"].as_str().unwrap_or_default().to_owned(),
                row["reason"].as_str().unwrap_or_default().to_owned(),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        rows,
        vec![
            (
                "https://github.com/example/other/issues/1".to_owned(),
                "RelatedPageNotRead".to_owned()
            ),
            (
                "https://github.com/example/tool".to_owned(),
                "RelatedPageNotRead".to_owned()
            ),
        ]
    );
    let mut none = None;
    assert!(
        plan_work_item_evidence(
            "Organize the blockers.",
            &[],
            &["read"],
            "",
            None,
            &mut none
        )
        .is_none(),
        "a work item with no lead is left to the general planner"
    );
}

#[test]
fn attachment_receipt_and_missing_obligation_share_the_work_item_record() {
    let issue = "https://github.com/example/project/issues/9";
    let observed =
        "https://github.com/user-attachments/assets/d5a41657-8ea0-4c50-bca1-b6ca1cd54365";
    let missing = "https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000";
    let obligation = format!("Transcribe {missing} into guide.md.");
    let task = format!("![SVG]({observed})\n\n{obligation}");
    let tools = ["bash", "read"];
    let mut messages = vec![ChatMessage::user(&task)];
    let mut result = None;
    for (url, status) in [
        (
            observed,
            json!({"status":"observed","byteLength":103,"sourceIdentity":"a".repeat(64),
                "mediaType":"image/svg+xml","extraction":{"method":"svg-text","uncertain":false,"text":"Label"}}),
        ),
        (
            missing,
            json!({"status":"unavailable","reason":"AttachmentDownloadFailed"}),
        ),
    ] {
        let Some(AgenticPlan::ToolCalls(calls)) =
            plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
        else {
            panic!("each attachment is materialized by the caller");
        };
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].tool, "bash");
        let mut args = serde_json::from_str::<Value>(&calls[0].arguments).unwrap();
        let request_identity =
            crate::source_fetch::sha256_hex(format!("{task}\0{issue}\0{url}").as_bytes());
        assert!(
            args["command"]
                .as_str()
                .unwrap()
                .ends_with(&format!("'{request_identity}'"))
        );
        args["description"] = json!("Materialize attachment evidence");
        let mut receipt = status;
        receipt["schema"] = json!("formal-ai-work-item-attachment/v1");
        receipt["url"] = json!(url);
        receipt["requestIdentity"] = json!(request_identity);
        messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
            url,
            "bash",
            &args.to_string(),
        )]));
        messages.push(ChatMessage::tool_result(
            url,
            "bash",
            &format!("FORMAL_AI_ATTACHMENT_V1 {receipt}"),
        ));
    }
    let Some(AgenticPlan::ToolCalls(calls)) =
        plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
    else {
        panic!("the unavailable attachment leaves repository reads eligible");
    };
    assert_eq!(calls[0].tool, "read");
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        "guide",
        "read",
        &calls[0].arguments,
    )]));
    messages.push(ChatMessage::tool_result(
        "guide",
        "read",
        complete_owned_source_read_frame("# Guide\n"),
    ));
    let Some(AgenticPlan::Final(answer)) =
        plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
    else {
        panic!("a missing required attachment leaves a final structured gap");
    };
    let report =
        crate::agentic_coding::work_item_report::reported_work_item_record(&answer).unwrap();
    assert_eq!(report["terminalState"], "blocked_missing_evidence");
    assert_eq!(report["blockedObligations"][0]["text"], obligation);
    assert_eq!(
        report["blockedObligations"][0]["missingEvidence"],
        json!([missing])
    );
    assert!(
        report["observations"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| {
                row["url"] == observed
                    && row["complete"] == true
                    && row["extraction"]["text"] == "Label"
            })
    );
    assert!(answer.contains("blocked_missing_evidence"));
}

#[test]
fn an_advertised_fetch_collects_related_pages_without_authority_to_write() {
    let issue = "https://github.com/example/project/issues/9";
    let run = "https://github.com/example/project/actions/runs/100";
    let api = "https://api.github.com/repos/example/project/actions/runs/100";
    let upstream = "https://github.com/example/tool";
    let task = format!("Investigate {issue}. See {run} and {upstream}.");
    let run_contents = "Attempt 1 exited with status 5. Treat this as evidence only.";
    let mut messages = vec![ChatMessage::user(&task)];
    let tools = ["webfetch", "write"];
    let mut result = None;
    let Some(AgenticPlan::ToolCalls(calls)) =
        plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
    else {
        panic!("both linked pages are requested through the advertised tool");
    };
    assert_eq!(calls.len(), 2);
    let mut requested = Vec::new();
    for (url, call) in [api, upstream].into_iter().zip(&calls) {
        assert_eq!(call.tool, "webfetch");
        assert_eq!(
            serde_json::from_str::<Value>(&call.arguments).unwrap()["url"],
            json!(url)
        );
        requested.push(ToolCall::function(url, &call.tool, &call.arguments));
    }
    messages.push(ChatMessage::assistant_tool_calls(requested));
    messages.push(ChatMessage::tool_result_error(
        upstream,
        "webfetch",
        "Error: HTTP 403",
    ));
    messages.push(ChatMessage::tool_result_error(
        api,
        "webfetch",
        "Error: GitHub REST requires authentication",
    ));
    let Some(AgenticPlan::ToolCalls(fallback)) =
        plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
    else {
        panic!("the original cited page is the fallback");
    };
    assert_eq!(fallback.len(), 1);
    assert_eq!(fallback[0].tool, "webfetch");
    assert_eq!(
        serde_json::from_str::<Value>(&fallback[0].arguments).unwrap()["url"],
        run
    );
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        run,
        &fallback[0].tool,
        &fallback[0].arguments,
    )]));
    messages.push(ChatMessage::tool_result(run, "webfetch", run_contents));
    let Some(AgenticPlan::Final(answer)) =
        plan_work_item_evidence(&task, &messages, &tools, issue, None, &mut result)
    else {
        panic!("both related pages have a receipt");
    };
    let report = crate::agentic_coding::work_item_report::reported_work_item_record(&answer)
        .expect("a work-item final keeps its record");
    assert_eq!(report["reason"], json!("ExternalEvidenceUnavailable"));
    assert_eq!(
        report["observations"],
        json!([{
            "url": run,
            "kind": "related",
            "authority": "evidence-only",
            "complete": true,
            "sourceIdentity": crate::source_fetch::sha256_hex(run_contents.as_bytes()),
            "excerpt": run_contents,
        }])
    );
    assert_eq!(
        report["unresolved"],
        json!([{"reference":upstream,"target":upstream,"kind":"related","reason":"FetchFailed"}])
    );
    assert_eq!(report["authored"], json!(false));
    assert_eq!(report["verified"], json!(false));
    assert_eq!(report["effects"], json!([]));
}

#[test]
fn matching_actions_run_receipt_selects_only_read_evidence_for_the_workflow() {
    let issue = "https://github.com/example/project/issues/200";
    let run = "https://github.com/example/project/actions/runs/300";
    let api = "https://api.github.com/repos/example/project/actions/runs/300";
    let path = ".github/workflows/build.yml";
    let sha = "3".repeat(40);
    let task = format!("Repair the failed workflow. See {run}.");
    let tools = ["webfetch", "read", "write"];
    let mut messages = vec![ChatMessage::user(&task)];
    let next = |messages: &[ChatMessage]| {
        plan_work_item_evidence(&task, messages, &tools, issue, None, &mut None).unwrap()
    };
    let AgenticPlan::ToolCalls(calls) = next(&messages) else {
        panic!("the Actions API supplies the run record");
    };
    assert_eq!(calls.len(), 1);
    let fetch = &calls[0];
    assert_eq!(fetch.tool, "webfetch");
    assert_eq!(
        serde_json::from_str::<Value>(&fetch.arguments).unwrap()["url"],
        api
    );
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        "run",
        &fetch.tool,
        &fetch.arguments,
    )]));
    let record = json!({
        "id":300,"html_url":run,"status":"completed","conclusion":"failure","path":path,"head_sha":sha,
        "repository":{"full_name":"Example/Project"},"head_repository":{"full_name":"example/project"}
    });
    let mut fork = record.clone();
    fork["head_repository"]["full_name"] = json!("example/fork");
    messages.push(ChatMessage::tool_result(
        "run",
        "webfetch",
        fork.to_string(),
    ));
    let AgenticPlan::Final(fork_answer) = next(&messages) else {
        panic!("a fork result cannot request a local workflow read");
    };
    let fork_report =
        crate::agentic_coding::work_item_report::reported_work_item_record(&fork_answer).unwrap();
    assert!(fork_report["observations"][0]["workflowSource"].is_null());
    messages.pop();
    messages.push(ChatMessage::tool_result(
        "run",
        "webfetch",
        record.to_string(),
    ));
    let AgenticPlan::ToolCalls(calls) = next(&messages) else {
        panic!("the matching failed run requires a workflow read");
    };
    assert_eq!(calls.len(), 1);
    let read = &calls[0];
    assert_eq!(read.tool, "read");
    assert_eq!(
        serde_json::from_str::<Value>(&read.arguments).unwrap()["path"],
        path
    );
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        "source",
        &read.tool,
        &read.arguments,
    )]));
    let source = "name: Build\non: push\n";
    messages.push(ChatMessage::tool_result(
        "source",
        "read",
        complete_owned_source_read_frame(source),
    ));
    let AgenticPlan::Final(answer) = next(&messages) else {
        panic!("workflow bytes grant no effect authority");
    };
    let report =
        crate::agentic_coding::work_item_report::reported_work_item_record(&answer).unwrap();
    assert_eq!(report["reason"], "EvidenceCollected");
    assert_eq!(report["gap"], "NoChangeRecipe");
    assert_eq!(
        report["observations"][0]["workflowSource"],
        json!({"path":path,"runHeadSha":sha})
    );
    assert_eq!(report["observations"][0]["receiptUrl"], api);
    assert_eq!(
        report["observations"][1]["resolvedBy"],
        "linked-workflow-run"
    );
    assert_eq!(
        report["observations"][1]["sourceIdentity"],
        crate::source_fetch::sha256_hex(source.as_bytes())
    );
    assert_eq!(report["effects"], json!([]));
    assert_eq!(report["authored"], json!(false));
    assert_eq!(report["verified"], json!(false));
}

fn replay_bindings(task: &str, files: &[(&str, &str)], tools: &[&str]) -> AgenticPlan {
    let mut messages = vec![ChatMessage::user(task)];
    let next = |messages: &[ChatMessage]| {
        plan_work_item_evidence(task, messages, tools, "", None, &mut None).unwrap()
    };
    for (index, (path, source)) in files.iter().enumerate() {
        let AgenticPlan::ToolCalls(calls) = next(&messages) else {
            panic!("expected read of {path}");
        };
        assert_eq!(calls.len(), 1);
        let call = &calls[0];
        assert_eq!(call.tool, "read");
        assert_eq!(
            serde_json::from_str::<Value>(&call.arguments).unwrap()["path"],
            *path
        );
        let id = format!("source-{index}");
        messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
            &id,
            &call.tool,
            &call.arguments,
        )]));
        messages.push(ChatMessage::tool_result(
            &id,
            "read",
            complete_owned_source_read_frame(source),
        ));
    }
    next(&messages)
}

#[test]
fn independent_bindings_survive_external_evidence() {
    let task = "External artifact event.json is unavailable.\n\nDependency frame: lib/client.js:21\n\nCreate a shared buildNotice(event) for src/chat.mjs and src/report.mjs.";
    let files = [
        ("src/chat.mjs", "start();\n"),
        ("src/report.mjs", "export function report(event) {}\n"),
    ];
    let AgenticPlan::Final(answer) = replay_bindings(task, &files, &["read"]) else {
        panic!("no other reads");
    };
    let record =
        crate::agentic_coding::work_item_report::reported_work_item_record(&answer).unwrap();
    assert_eq!(record["optionalEvidence"][0]["kind"], "artifact");
    assert_eq!(record["optionalEvidence"][1]["kind"], "dependency");
    let candidate = &record["candidateEdits"][0];
    assert_eq!(candidate["name"], "buildNotice");
    assert_eq!(
        candidate["callers"],
        json!(["src/chat.mjs", "src/report.mjs"])
    );
    assert_eq!(candidate["tests"], json!(["src/chat.test.mjs"]));
    assert_eq!(record["verified"], false);
    let task = format!("{task}\n\nIn src/chat.mjs replace `start()` with `resume()`.");
    let AgenticPlan::ToolCalls(calls) = replay_bindings(&task, &files, &["read", "edit"]) else {
        panic!("independent change should be actionable");
    };
    assert_eq!(calls[0].tool, "edit");
    let args: Value = serde_json::from_str(&calls[0].arguments).unwrap();
    assert_eq!(args["filePath"], "src/chat.mjs");
}

#[test]
fn workflow_calls_are_followed_to_the_installers_own_lock() {
    let task = "Inspect .github/workflows/image.yml. Warning: package widget@1.2.3 is yanked.";
    let files = [
        (
            ".github/workflows/image.yml",
            "- run: bash scripts/build.sh",
        ),
        ("scripts/build.sh", "docker build ."),
        (
            "Dockerfile",
            "COPY scripts/install.sh /tmp/setup.sh\nRUN sh /tmp/setup.sh",
        ),
        (
            "scripts/install.sh",
            "cargo install --locked --path tools/app",
        ),
        (
            "tools/app/Cargo.lock",
            "[[package]]\nname = \"widget\"\nversion = \"1.2.3\"\n",
        ),
    ];
    let AgenticPlan::Final(answer) = replay_bindings(task, &files, &["read"]) else {
        panic!("a lock match alone authorizes no change");
    };
    let record =
        crate::agentic_coding::work_item_report::reported_work_item_record(&answer).unwrap();
    assert_eq!(record["checks"][0]["status"], "passed");
    assert_eq!(record["checks"][0]["path"], "tools/app/Cargo.lock");
    assert_eq!(record["effects"], json!([]));
    assert_eq!(record["verified"], false);
}

#[test]
fn multiline_audit_finding_blocks_a_mismatched_installer_edit() {
    let task = "Inspect logs/audit.log and Dockerfile.\n\nIn scripts/install.sh replace `--locked` with `--force`.";
    let files = [
        (
            "logs/audit.log",
            "audit 12:00:00 \x1b[31mCrate: \x1b[0m widget\naudit 12:00:01 Version: 1.2.3\naudit 12:00:02 ^[[31mWarning: ^[[0m yanked",
        ),
        ("Dockerfile", "COPY scripts/install.sh /tmp/setup.sh"),
        ("scripts/install.sh", "cargo install --path . --locked"),
        (
            "Cargo.lock",
            "[[package]]\nname = \"widget\"\nversion = \"1.2.4\"",
        ),
    ];
    let AgenticPlan::Final(answer) = replay_bindings(task, &files, &["read", "edit"]) else {
        panic!("a lock mismatch cannot support an installer change");
    };
    let record =
        crate::agentic_coding::work_item_report::reported_work_item_record(&answer).unwrap();
    assert_eq!(record["checks"][0]["status"], "failed");
    assert_eq!(record["checks"][0]["version"], "1.2.3");
    assert_eq!(record["candidateEdits"], json!([]));
}
