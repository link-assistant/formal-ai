//! End-to-end context export coverage for issue #822.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use formal_ai::conversation_context::conversation_context_to_lino;
use formal_ai::dialog_log::write_dialog_exchange;
use serde_json::{Value, json};
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

fn temporary_directory(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock after epoch")
        .as_nanos();
    std::env::temp_dir().join(format!(
        "formal-ai-issue-822-{}-{label}-{nonce}",
        std::process::id()
    ))
}

fn create_opencode_fixture(path: &std::path::Path, session: &str) {
    let script = r"
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute('CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, model TEXT, version TEXT, time_created INTEGER, time_updated INTEGER)')
db.execute('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)')
db.execute('CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)')
session = sys.argv[2]
db.execute('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)', (session, '/workspace/a:b', json.dumps({'providerID':'formalai','id':'formal-ai'}), '1.18.4', 1, 9))
db.execute('INSERT INTO message VALUES (?, ?, ?, ?, ?)', ('msg_b', session, 2, 4, json.dumps({'role':'assistant','tokens':{'input':31},'cost':0.01})))
db.execute('INSERT INTO message VALUES (?, ?, ?, ?, ?)', ('msg_a', session, 1, 1, json.dumps({'role':'user'})))
db.execute('INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)', ('part_b', 'msg_b', session, 4, 4, json.dumps({'type':'tool','tool':'websearch','state':{'status':'completed','output':'result','input':{'unsafe:key':'preserved'}}})))
db.execute('INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)', ('part_a', 'msg_a', session, 1, 1, json.dumps({'type':'text','text':'true'})))
db.commit()
";
    let output = Command::new("python3")
        .args(["-c", script])
        .arg(path)
        .arg(session)
        .output()
        .expect("create SQLite fixture");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn opencode_export_is_complete_native_read_only_and_deterministic() {
    let directory = temporary_directory("opencode");
    fs::create_dir_all(&directory).unwrap();
    let database = directory.join("opencode.db");
    create_opencode_fixture(&database, "ses_fixture");
    let before = fs::read(&database).unwrap();

    let run = |format: Option<&str>| {
        Command::new(env!("CARGO_BIN_EXE_formal-ai"))
            .args([
                "--silent",
                "context",
                "export",
                "--session",
                "ses_fixture",
                "--source",
                "opencode",
                "--db",
            ])
            .arg(&database)
            .args(
                format
                    .map(|value| ["--format", value])
                    .into_iter()
                    .flatten(),
            )
            .output()
            .expect("run OpenCode context export")
    };
    let first = run(None);
    let second = run(None);
    let json = run(Some("json"));
    assert!(
        first.status.success(),
        "{}",
        String::from_utf8_lossy(&first.stderr)
    );
    assert_eq!(first.stdout, second.stdout, "export must be deterministic");
    assert_eq!(
        before,
        fs::read(&database).unwrap(),
        "database was modified"
    );

    let lino = String::from_utf8(first.stdout).unwrap();
    assert!(
        json.status.success(),
        "{}",
        String::from_utf8_lossy(&json.stderr)
    );
    let tree: Value = serde_json::from_slice(&json.stdout).expect("OpenCode JSON export");
    assert_eq!(
        lino,
        conversation_context_to_lino("ses_fixture", &tree),
        "OpenCode and arbitrary JSON exports must use one shared LiNo serializer"
    );
    for expected in [
        "conversation ses_fixture",
        "directory \"/workspace/a:b\"",
        "providerID formalai",
        "role user",
        "role assistant",
        "tool websearch",
        "tokens",
        "cost 0.01",
        "output result",
        "text \"true\"",
        "name \"unsafe:key\"",
        "value preserved",
    ] {
        assert!(lino.contains(expected), "missing {expected:?}:\n{lino}");
    }
    assert_eq!(lino.matches("    message\n").count(), 2, "{lino}");
    assert_eq!(lino.matches("      part\n").count(), 2, "{lino}");
    assert!(!lino.contains("message_0"), "{lino}");
    assert!(lino.find("id msg_a") < lino.find("id msg_b"), "{lino}");
    links_notation::parse_lino(&lino).expect("OpenCode output must satisfy canonical grammar");

    fs::remove_dir_all(directory).unwrap();
}

#[test]
fn general_json_converter_defaults_to_links_notation() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .args(["--silent", "context", "json-to-lino"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("start converter");
    child
        .stdin
        .take()
        .unwrap()
        .write_all(br#"{"messages":[{"role":"user","content":"a:b"}]}"#)
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let lino = String::from_utf8(output.stdout).unwrap();
    assert!(lino.contains("messages\n  message\n"), "{lino}");
    assert!(lino.contains("content \"a:b\""), "{lino}");
    assert!(!lino.contains("message_0"), "{lino}");
}

#[test]
fn report_context_filenames_cannot_escape_the_temp_directory() {
    let directory = temporary_directory("safe-report-path");
    let temp = directory.join("tmp");
    fs::create_dir_all(&temp).unwrap();
    let database = directory.join("opencode.db");
    let session = "../../session name";
    create_opencode_fixture(&database, session);
    let report = directory.join("report.md");

    let output = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .args([
            "--silent",
            "report",
            "body",
            "--session",
            session,
            "--source",
            "opencode",
            "--db",
        ])
        .arg(&database)
        .arg("--output")
        .arg(&report)
        .env("TMPDIR", &temp)
        .output()
        .expect("run report with an unsafe session component");

    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(report.is_file());
    assert!(
        temp.join("formal-ai-context-------session-name.lino")
            .is_file(),
        "the default context copy must stay inside the temporary directory"
    );
    assert!(
        !directory.join("session name.lino").exists(),
        "the session must not escape through the generated filename"
    );
    fs::remove_dir_all(directory).unwrap();
}

#[test]
fn local_context_learning_uses_the_dialog_log_without_a_server() {
    let directory = temporary_directory("learn");
    fs::create_dir_all(&directory).unwrap();
    let dialog_id = "issue-832-local-learning";
    let request = json!({
        "model": "formal-ai",
        "messages": [{"role": "user", "content": "Report this conversation"}]
    })
    .to_string();
    write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[("X-Formal-AI-Dialog-ID", dialog_id)],
        &request,
        200,
        "application/json",
        r#"{"choices":[{"message":{"role":"assistant","content":"Recorded."}}]}"#,
    )
    .expect("dialog fixture");
    let memory = directory.join("memory.lino");
    let learn = |format: &[&str]| {
        let output = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
            .args([
                "--silent",
                "context",
                "learn",
                "--session",
                dialog_id,
                "--log-dir",
            ])
            .arg(&directory)
            .args(format)
            .env("FORMAL_AI_MEMORY_PATH", &memory)
            .output()
            .expect("run local context learning");
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        output.stdout
    };

    // Issue #1666: by default the command answers in one sentence in the
    // conversation's language, with no JSON and no diagnostic record.
    let sentence = String::from_utf8(learn(&[])).expect("UTF-8 sentence");
    assert_eq!(
        sentence.trim_end(),
        formal_ai::seed::localized_response("context-learn-queued", "en").expect("queued sentence")
    );
    assert!(!sentence.contains("formal-ai-log-v1"), "{sentence}");

    let result: Value =
        serde_json::from_slice(&learn(&["--format", "json"])).expect("learning JSON");
    assert_eq!(result["queued_for_dreaming"], true);
    assert_eq!(result["dialog_id"], dialog_id);
    assert_eq!(result["learned"], true);
    assert!(memory.is_file(), "reported context was not stored");
    fs::remove_dir_all(directory).unwrap();
}

#[test]
fn verbose_is_global_default_and_silent_is_available() {
    let help = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .arg("--help")
        .output()
        .unwrap();
    let text = String::from_utf8(help.stdout).unwrap();
    assert!(text.contains("--verbose"), "{text}");
    assert!(text.contains("enabled by default"), "{text}");
    assert!(text.contains("--silent"), "{text}");
}

#[cfg(unix)]
#[test]
fn local_report_body_builds_complete_context_without_invoking_github() {
    let directory = temporary_directory("report");
    let bin = directory.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let dialog_id = "issue-840-atomic-report";
    let request = json!({
        "model": "formal-ai",
        "messages": [{"role": "user", "content": "A complete context report"}]
    })
    .to_string();
    write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[("X-Formal-AI-Dialog-ID", dialog_id)],
        &request,
        200,
        "application/json",
        r#"{"choices":[{"message":{"role":"assistant","content":"Observed answer."}}]}"#,
    )
    .expect("dialog fixture");

    let gh = bin.join("gh");
    fs::write(
        &gh,
        r#"#!/bin/sh
printf '%s\n' "$*" > "$GH_ARGS_CAPTURE"
if [ "$1 $2" = "issue create" ]; then
  while [ "$#" -gt 0 ]; do
    if [ "$1" = "--body-file" ]; then
      shift
      ls -ld "$1" | cut -c 1-10 > "$GH_BODY_MODE_CAPTURE"
      cp "$1" "$GH_BODY_CAPTURE"
      break
    fi
    shift
  done
  printf 'https://github.com/link-assistant/formal-ai/issues/99999\n'
  exit 0
fi
exit 1
"#,
    )
    .unwrap();
    let mut permissions = fs::metadata(&gh).unwrap().permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(&gh, permissions).unwrap();
    let args_capture = directory.join("gh-args.txt");
    let body_capture = directory.join("gh-body.md");
    let body_mode_capture = directory.join("gh-body-mode.txt");
    let context_capture = directory.join("complete-context.lino");
    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );

    let output = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .args([
            "--silent",
            "report",
            "body",
            "--session",
            dialog_id,
            "--source",
            "server",
            "--log-dir",
        ])
        .arg(&directory)
        .arg("--output")
        .arg(&body_capture)
        .arg("--context-output")
        .arg(&context_capture)
        .env("FORMAL_AI_DIALOG_LOG_DIR", &directory)
        .env("PATH", path)
        .env("GH_ARGS_CAPTURE", &args_capture)
        .env("GH_BODY_CAPTURE", &body_capture)
        .env("GH_BODY_MODE_CAPTURE", &body_mode_capture)
        .output()
        .expect("run local context report");

    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(output.stdout, [] as [u8; 0]);
    assert!(
        !args_capture.exists(),
        "rendering an inline report body must not contact GitHub"
    );
    let body = fs::read_to_string(body_capture).unwrap();
    for expected in [
        "## Environment",
        "## Reproduction of dialog",
        "### Complete agentic context",
        "```lino",
        "conversation issue-840-atomic-report",
        "A complete context report",
        "Observed answer.",
    ] {
        assert!(body.contains(expected), "missing {expected:?}:\n{body}");
    }
    assert!(
        fs::read_to_string(context_capture)
            .unwrap()
            .contains("conversation issue-840-atomic-report"),
        "the complete context copy was not preserved"
    );
    fs::remove_dir_all(directory).unwrap();
}

#[cfg(unix)]
#[test]
fn oversized_local_report_body_links_the_full_gist_and_keeps_a_bounded_excerpt() {
    let directory = temporary_directory("large-report");
    let bin = directory.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let dialog_id = "issue-840-large-atomic-report";
    let request = json!({
        "model": "formal-ai",
        "messages": [{"role": "user", "content": format!("{}TAIL-EVIDENCE", "x".repeat(100_000))}]
    })
    .to_string();
    write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[("X-Formal-AI-Dialog-ID", dialog_id)],
        &request,
        200,
        "application/json",
        r#"{"choices":[{"message":{"role":"assistant","content":"Large answer."}}]}"#,
    )
    .expect("large dialog fixture");

    let gh = bin.join("gh");
    fs::write(
        &gh,
        r#"#!/bin/sh
printf '%s\n' "$*" >> "$GH_ARGS_CAPTURE"
if [ "$1 $2" = "gist create" ]; then
  printf 'https://gist.github.com/example/complete-context\n'
  exit 0
fi
if [ "$1 $2" = "issue create" ]; then
  while [ "$#" -gt 0 ]; do
    if [ "$1" = "--body-file" ]; then
      shift
      cp "$1" "$GH_BODY_CAPTURE"
      break
    fi
    shift
  done
  printf 'https://github.com/link-assistant/formal-ai/issues/99998\n'
  exit 0
fi
exit 1
"#,
    )
    .unwrap();
    let mut permissions = fs::metadata(&gh).unwrap().permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(&gh, permissions).unwrap();
    let args_capture = directory.join("gh-args.txt");
    let body_capture = directory.join("gh-body.md");
    let context_capture = directory.join("complete-context.lino");
    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );

    let output = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .args([
            "--silent",
            "report",
            "body",
            "--session",
            dialog_id,
            "--source",
            "server",
            "--log-dir",
        ])
        .arg(&directory)
        .arg("--output")
        .arg(&body_capture)
        .arg("--context-output")
        .arg(&context_capture)
        .env("FORMAL_AI_DIALOG_LOG_DIR", &directory)
        .env("PATH", path)
        .env("GH_ARGS_CAPTURE", &args_capture)
        .env("GH_BODY_CAPTURE", &body_capture)
        .output()
        .expect("run large local context report");

    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let args = fs::read_to_string(args_capture).unwrap();
    assert!(
        args.contains("gist create --filename complete-context.lino"),
        "{args}"
    );
    assert!(!args.contains("issue create"), "{args}");
    let body = fs::read_to_string(body_capture).unwrap();
    assert!(body.contains("https://gist.github.com/example/complete-context"));
    assert!(
        body.len() < 65_536,
        "GitHub issue body was {} bytes",
        body.len()
    );
    assert!(body.contains("... omitted "), "{body}");
    let complete = fs::read_to_string(context_capture).unwrap();
    assert!(complete.contains("TAIL-EVIDENCE"));
    assert!(complete.len() > body.len());
    fs::remove_dir_all(directory).unwrap();
}

#[cfg(unix)]
#[test]
fn issue_989_report_body_uploads_harness_server_and_merged_contexts_separately() {
    let directory = temporary_directory("issue-989-separate-contexts");
    let bin = directory.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let database = directory.join("opencode.db");
    create_opencode_fixture(&database, "ses_fixture");
    write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[("X-Formal-AI-Dialog-ID", "ses_fixture")],
        &json!({
            "model": "formal-ai",
            "messages": [{"role": "user", "content": "server-side evidence"}]
        })
        .to_string(),
        200,
        "application/json",
        r#"{"choices":[{"message":{"role":"assistant","content":"server answer"}}]}"#,
    )
    .expect("server dialog fixture");

    let gh = bin.join("gh");
    fs::write(
        &gh,
        r#"#!/bin/sh
printf '%s\n' "$*" >> "$GH_ARGS_CAPTURE"
if [ "$1 $2" = "gist create" ]; then
  for argument do
    last_argument="$argument"
  done
  printf 'https://gist.github.com/example/%s\n' "${last_argument##*/}"
  exit 0
fi
exit 1
"#,
    )
    .unwrap();
    let mut permissions = fs::metadata(&gh).unwrap().permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(&gh, permissions).unwrap();
    let args_capture = directory.join("gh-args.txt");
    let body_capture = directory.join("report.md");
    let context_capture = directory.join("merged.lino");
    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );

    let output = Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .args([
            "--silent",
            "report",
            "body",
            "--session",
            "ses_fixture",
            "--source",
            "both",
            "--db",
        ])
        .arg(&database)
        .arg("--log-dir")
        .arg(&directory)
        .arg("--output")
        .arg(&body_capture)
        .arg("--context-output")
        .arg(&context_capture)
        .arg("--separate-context-links")
        .env("PATH", path)
        .env("GH_ARGS_CAPTURE", &args_capture)
        .output()
        .expect("run issue #989 report export");

    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let arguments = fs::read_to_string(args_capture).unwrap();
    assert_eq!(arguments.lines().count(), 3, "{arguments}");
    for expected in [
        "gist create --filename formal-ai-harness-context-ses_fixture.lino",
        "gist create --filename formal-ai-server-context-ses_fixture.lino",
        "gist create --filename merged.lino",
    ] {
        assert!(
            arguments.contains(expected),
            "missing {expected:?}:\n{arguments}"
        );
    }

    let body = fs::read_to_string(body_capture).unwrap();
    for expected in [
        "### Harness context",
        "### Server context",
        "### Merged context",
        "https://gist.github.com/example/formal-ai-harness-context-ses_fixture.lino",
        "https://gist.github.com/example/formal-ai-server-context-ses_fixture.lino",
        "https://gist.github.com/example/merged.lino",
    ] {
        assert!(body.contains(expected), "missing {expected:?}:\n{body}");
    }
    assert!(
        !body.contains("```lino"),
        "separate report links must not merge context into one code block:\n{body}"
    );
    fs::remove_dir_all(directory).unwrap();
}
