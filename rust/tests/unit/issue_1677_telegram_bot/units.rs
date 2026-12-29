//! Pure building blocks of the issue #1677 bot: settings precedence, the
//! sandbox plan, path confinement, rendering and retention.

use std::collections::HashMap;

use formal_ai::telegram_bot::sandbox::{SandboxJob, SnippetLanguage, job_from_run_arguments, plan};
use formal_ai::telegram_bot::settings::{BotSettings, RawSettings, SandboxRunner};
use formal_ai::telegram_bot::workspace::{Conversation, cleanup_expired, scope_identifier};

use super::support::TempDir;

fn global_with(dir: &TempDir, file: &str, env: &[(&str, &str)]) -> BotSettings {
    let state = dir.0.join("state");
    std::fs::create_dir_all(&state).unwrap();
    std::fs::write(state.join("settings.lino"), file).unwrap();
    let mut map: HashMap<String, String> = env
        .iter()
        .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
        .collect();
    map.insert(
        String::from("FORMAL_AI_TELEGRAM_STATE_DIR"),
        state.display().to_string(),
    );
    BotSettings::global(&|name| map.get(name).cloned())
}

// ---- defaults and precedence ----------------------------------------------

#[test]
fn defaults_are_docker_first_private_denied_and_idle_reset_on() {
    let settings = BotSettings::defaults(std::path::PathBuf::from("/tmp/x"));
    assert!(settings.execution_enabled);
    assert_eq!(settings.sandbox_runner, SandboxRunner::Docker);
    assert!(!settings.sandbox_network_enabled);
    assert!(!settings.private_allowed);
    assert!(settings.public_allowed);
    assert!(settings.triggers.is_empty());
    assert!(settings.idle_reset);
    assert_eq!(settings.idle_reset_minutes, 60);
    assert_eq!(settings.retention_days, 7);
    assert!(settings.question_log);
    assert!(settings.agreement_enabled);
    assert!(settings.guest_enabled);
    assert!(!settings.inline_enabled);
    assert!(settings.image_allowed(&settings.sandbox_image));
}

#[test]
fn environment_overrides_the_global_file_which_overrides_defaults() {
    let dir = TempDir::new("precedence");
    let settings = global_with(
        &dir,
        "sandbox.timeout_seconds 30\nworkspace.idle_reset_minutes 15\n",
        &[("FORMAL_AI_TELEGRAM_SANDBOX_TIMEOUT_SECONDS", "20")],
    );
    assert!(settings.problems.is_empty(), "{:?}", settings.problems);
    assert_eq!(settings.sandbox_timeout_seconds, 20, "env beats file");
    assert_eq!(settings.idle_reset_minutes, 15, "file beats default");
    assert_eq!(settings.retention_days, 7, "default");
}

#[test]
fn invalid_values_are_reported_not_silently_applied() {
    let dir = TempDir::new("invalid");
    let settings = global_with(&dir, "sandbox.pids lots\n", &[]);
    assert_eq!(settings.sandbox_pids, 256);
    assert!(settings.problems.iter().any(|p| p.contains("sandbox.pids")));
}

#[test]
fn conversation_settings_cannot_touch_pinned_keys_and_may_only_restrict() {
    let global = BotSettings::defaults(std::path::PathBuf::from("/tmp/x"));
    let (raw, problems) = RawSettings::parse(
        "sandbox.image evil/image\nsandbox.network true\nsandbox.timeout_seconds 10\n\
         workspace.idle_reset_minutes 5\ntriggers \"^bot:\"\n",
    );
    assert!(problems.is_empty(), "{problems:?}");
    let scoped = global.scoped(&raw);
    assert_eq!(scoped.sandbox_image, global.sandbox_image);
    assert!(
        !scoped.sandbox_network_enabled,
        "a chat cannot open the network"
    );
    assert_eq!(scoped.sandbox_timeout_seconds, 10, "restricting is fine");
    assert_eq!(scoped.idle_reset_minutes, 5);
    assert_eq!(scoped.triggers, vec![String::from("^bot:")]);
    let text = scoped.problems.join("\n");
    assert!(
        text.contains("`sandbox.image` is pinned globally"),
        "{text}"
    );
    assert!(
        text.contains("`sandbox.network` is pinned globally"),
        "{text}"
    );

    let (relax, _) = RawSettings::parse("sandbox.timeout_seconds 600\n");
    let relaxed = global.scoped(&relax);
    assert_eq!(relaxed.sandbox_timeout_seconds, 60);
    assert!(
        relaxed
            .problems
            .join("\n")
            .contains("`sandbox.timeout_seconds` may only be restricted"),
        "{:?}",
        relaxed.problems
    );
}

#[cfg(unix)]
#[test]
fn bot_writes_stay_in_the_workspace_when_paths_are_symbolic_links() {
    use std::os::unix::fs::symlink;
    use std::path::Path;

    let dir = TempDir::new("workspace-writes");
    let workspace = Conversation::open(&dir.0, 1).unwrap();
    let sibling = Conversation::open(&dir.0, 2).unwrap();
    let original = sibling.workspace.join("notes.txt");
    std::fs::write(&original, "sibling data").unwrap();
    symlink(&sibling.workspace, workspace.workspace.join("inbox")).unwrap();
    symlink(&original, workspace.workspace.join("result.txt")).unwrap();

    assert!(
        workspace
            .write_file(Path::new("inbox/notes.txt"), "new")
            .is_err()
    );
    workspace
        .write_file(Path::new("result.txt"), "local result")
        .unwrap();
    assert_eq!(std::fs::read_to_string(&original).unwrap(), "sibling data");
    assert_eq!(
        std::fs::read_to_string(workspace.workspace.join("result.txt")).unwrap(),
        "local result"
    );
}

#[test]
fn raw_settings_round_trip() {
    let mut raw = RawSettings::default();
    raw.set("sandbox.memory", "256m");
    raw.set("triggers", "^x");
    let (parsed, problems) = RawSettings::parse(&raw.render());
    assert!(problems.is_empty(), "{problems:?}");
    assert_eq!(
        parsed.get("sandbox.memory"),
        Some(&[String::from("256m")][..])
    );
}

// ---- sandbox plan and mount isolation ----------------------------------

#[test]
fn the_plan_mounts_only_the_playground_without_network_and_with_limits() {
    let dir = TempDir::new("plan");
    let settings = BotSettings::defaults(dir.0.join("state"));
    let conversation = Conversation::open(&settings.state_dir, 42).unwrap();
    let job = SandboxJob::Snippet {
        language: SnippetLanguage::from_tag("python").unwrap(),
        code: String::from("print(1)"),
    };
    let invocation = plan(&settings, &conversation, &job, 7).unwrap();
    let args = invocation.arguments.join(" ");
    assert_eq!(invocation.program, "docker");
    assert!(args.starts_with("run --rm"), "{args}");
    assert_eq!(args.matches("--volume").count(), 1, "{args}");
    assert_eq!(args.matches("--mount").count(), 0, "{args}");
    assert!(args.contains(&format!("{}:/workspace", conversation.workspace.display())));
    assert!(!args.contains("docker.sock"));
    assert!(args.contains("--network none"));
    assert!(args.contains("--cap-drop ALL"));
    assert!(args.contains("--security-opt no-new-privileges"));
    assert!(args.contains("--pids-limit 256"));
    assert!(args.contains("--memory"));
    assert!(args.contains(&format!(
        "formal-ai.telegram.scope={}",
        scope_identifier(42)
    )));
    assert_eq!(
        invocation.backend,
        format!("docker:{}", settings.sandbox_image)
    );
}

#[test]
fn the_plan_refuses_unlisted_images_and_disabled_execution() {
    let dir = TempDir::new("plan-refuse");
    let mut settings = BotSettings::defaults(dir.0.join("state"));
    let conversation = Conversation::open(&settings.state_dir, 1).unwrap();
    let job = SandboxJob::Command(String::from("true"));
    settings.sandbox_image = String::from("evil/image:latest");
    let (backend, reason) = plan(&settings, &conversation, &job, 1).unwrap_err();
    assert_eq!(backend, "docker:evil/image:latest");
    assert!(reason.contains("allow"), "{reason}");
    let mut settings = BotSettings::defaults(dir.0.join("state"));
    settings.execution_enabled = false;
    let (_, reason) = plan(&settings, &conversation, &job, 1).unwrap_err();
    assert!(reason.contains("execution.enabled"), "{reason}");
    settings.execution_enabled = true;
    settings.sandbox_network_enabled = true;
    let args = plan(&settings, &conversation, &job, 1)
        .unwrap()
        .arguments
        .join(" ");
    assert!(args.contains("--network bridge"), "{args}");
}

#[test]
fn start_enforces_the_same_limits_as_docker_without_extra_mounts() {
    let dir = TempDir::new("start-plan");
    let mut settings = BotSettings::defaults(dir.0.join("state"));
    settings.sandbox_runner = SandboxRunner::Start;
    let conversation = Conversation::open(&settings.state_dir, 42).unwrap();
    let job = SandboxJob::Command(String::from("printf '%s' hello"));
    let invocation = plan(&settings, &conversation, &job, 7).unwrap();
    let args = invocation.arguments.join(" ");
    assert_eq!(invocation.program, "$");
    assert!(args.contains("--isolated docker --attached --shell bash"));
    assert!(args.contains("--auto-remove-docker-container"));
    assert!(args.contains(&format!("--session {}", invocation.container_name)));
    assert_eq!(args.matches("--volume").count(), 1, "{args}");
    assert!(!args.contains("--mount"));
    assert!(args.contains(&format!(
        "--volume {}:/workspace",
        conversation.workspace.display()
    )));
    for argument in [
        "--network none",
        "--cap-drop ALL",
        "--security-opt no-new-privileges",
        "--init",
        "--memory 512m",
        "--memory-swap 512m",
        "--cpus 1",
        "--pids-limit 256",
    ] {
        assert!(args.contains(argument), "missing {argument} in {args}");
    }
    assert!(args.ends_with("-- bash -l -c cd /workspace && printf '%s' hello"));
}

#[test]
fn run_arguments_parse_into_jobs() {
    assert_eq!(job_from_run_arguments("").unwrap(), None);
    assert_eq!(
        job_from_run_arguments("ls -la").unwrap(),
        Some(SandboxJob::Command(String::from("ls -la")))
    );
    let fenced = job_from_run_arguments("```python\nprint(2)\n```").unwrap();
    assert!(
        matches!(fenced, Some(SandboxJob::Snippet { .. })),
        "{fenced:?}"
    );
}

#[test]
fn workspaces_are_separate_per_chat_and_paths_stay_inside() {
    let dir = TempDir::new("resolve");
    let state = dir.0.join("state");
    let a = Conversation::open(&state, 1).unwrap();
    let b = Conversation::open(&state, -100_1).unwrap();
    assert_ne!(a.workspace, b.workspace);
    assert!(!a.workspace.starts_with(&b.root) && !b.workspace.starts_with(&a.root));
    std::fs::write(a.workspace.join("ok.txt"), "x").unwrap();
    assert!(a.resolve("ok.txt").is_some());
    assert!(a.resolve("../settings.lino").is_none());
    assert!(a.resolve("/etc/passwd").is_none());
    assert!(a.resolve("").is_none());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink("/etc", a.workspace.join("escape")).unwrap();
        assert!(a.resolve("escape/passwd").is_none());
    }
}

// ---- rendering -----------------------------------------------------------

#[test]
fn markdown_renders_to_telegram_html_and_long_code_splits_balanced() {
    use formal_ai::telegram::render_bot_reply;
    let parts = render_bot_reply(
        "**bold** and `x`\n\n```rust\nfn main() {}\n```",
        None,
        &[],
        true,
    );
    assert_eq!(parts.len(), 1);
    assert!(parts[0].contains("<b>bold</b>"), "{}", parts[0]);
    assert!(
        parts[0].contains("<pre><code class=\"language-rust\">"),
        "{}",
        parts[0]
    );

    let body: String = (0..600)
        .map(|i| format!("let value_{i} = {i};\n"))
        .collect();
    let parts = render_bot_reply(&format!("```rust\n{body}```"), None, &[], true);
    assert!(parts.len() > 1);
    for part in &parts {
        assert!(part.len() <= 4096);
        assert_eq!(
            part.matches("<pre>").count(),
            part.matches("</pre>").count(),
            "{part}"
        );
    }
    let plain = render_bot_reply("**bold**", None, &[], false);
    assert_eq!(plain, vec![String::from("**bold**")]);
}

// ---- retention -----------------------------------------------------------

#[test]
fn conversations_idle_seven_days_are_deleted() {
    let dir = TempDir::new("cleanup");
    let state = dir.0.join("state");
    let old = Conversation::open(&state, 1).unwrap();
    let fresh = Conversation::open(&state, 2).unwrap();
    let now = 100 * 86_400;
    old.touch(now - 8 * 86_400);
    fresh.touch(now - 6 * 86_400);
    let removed = cleanup_expired(&state, 7, now);
    assert_eq!(removed, vec![scope_identifier(1)]);
    assert!(!old.root.exists());
    assert!(fresh.root.exists());
    assert!(
        cleanup_expired(&state, 0, now * 10).is_empty(),
        "0 keeps all"
    );
}

#[test]
fn question_logs_expire_and_redact() {
    use formal_ai::telegram_bot::question_log::{cleanup, day_stamp, log_file, redact_text};
    let dir = TempDir::new("qlog-clean");
    let now = 400 * 86_400;
    let old_day = now - 31 * 86_400;
    let old = dir
        .0
        .join(format!("questions-{}.jsonl", day_stamp(old_day)));
    let fresh = dir
        .0
        .join(format!("questions-{}.jsonl", day_stamp(now - 86_400)));
    let unrelated = dir.0.join("questions-backup2026.jsonl");
    let mut settings = BotSettings::defaults(dir.0.clone());
    settings.question_log_dir = dir.0.clone();
    settings.question_log_lino = true;
    settings
        .apply("question_log.rotation", &["hourly".into()])
        .unwrap();
    let hourly = log_file(&settings, old_day + 7_200);
    assert_eq!(
        hourly,
        dir.0
            .join(format!("questions-{}-02.lino", day_stamp(old_day)))
    );
    std::fs::write(&old, "{}\n").unwrap();
    std::fs::write(&hourly, "{}\n").unwrap();
    std::fs::write(&fresh, "{}\n").unwrap();
    std::fs::write(&unrelated, "{}\n").unwrap();
    let removed = cleanup(&dir.0, 30, now);
    assert_eq!(removed.len(), 2);
    assert!(removed.contains(&old) && removed.contains(&hourly));
    assert!(fresh.exists());
    assert!(unrelated.exists());
    let redacted = redact_text(
        "mail a@b.org, call +1 555 123 4567, token 123456:ABCdefGhIJKlmNoPQRstuVWxyz012345678",
    );
    assert!(!redacted.contains("a@b.org"), "{redacted}");
    assert!(!redacted.contains("555 123 4567"), "{redacted}");
    assert!(!redacted.contains("ABCdefGhIJ"), "{redacted}");
}

#[test]
fn attachments_are_limited_by_size_and_type() {
    use formal_ai::telegram_bot::attachments::{InboundFile, inbound_refusal, safe_file_name};
    let mut settings = BotSettings::defaults(std::path::PathBuf::from("/tmp/x"));
    let file = |size| InboundFile {
        file_id: String::from("F"),
        name: String::from("a.txt"),
        mime_type: String::from("text/plain"),
        size: Some(size),
    };
    assert!(inbound_refusal(&settings, &file(10)).is_none());
    assert!(inbound_refusal(&settings, &file(21 * 1024 * 1024)).is_some());
    settings.inbound_attachments = false;
    assert!(inbound_refusal(&settings, &file(10)).is_some());
    assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
    assert!(!safe_file_name("..").contains(".."));
}

#[test]
fn replies_follow_the_language_of_the_message_or_the_client() {
    use formal_ai::telegram_bot::{say, update_language, with_reply_language};
    use serde_json::json;

    let russian = json!({"update_id": 1, "message": {"text": "Привет, напиши программу на Python", "from": {"id": 7}}});
    assert_eq!(update_language(&russian), "ru");
    let command = json!({"update_id": 2, "message": {"text": "/help", "from": {"id": 7, "language_code": "es-ES"}}});
    assert_eq!(update_language(&command), "es");
    let unknown = json!({"update_id": 3, "message": {"text": "/help", "from": {"id": 7}}});
    assert_eq!(update_language(&unknown), "en");

    let english = say("get_usage", &[]);
    for language in ["ru", "hi", "zh", "es"] {
        let localized = with_reply_language(language, || say("get_usage", &[]));
        assert_ne!(localized, english, "{language} reply falls back to English");
        assert!(
            localized.contains("`/get <path>`"),
            "{language} reply lost the command: {localized}"
        );
    }
    assert_eq!(
        say("get_usage", &[]),
        english,
        "the reply language is restored after the closure"
    );
}
