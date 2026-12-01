//! Issue #1677: Docker-first Telegram coding assistant.
//!
//! Drives the stateful bot (`formal_ai::telegram_bot`) through a recording
//! fake Bot API and a fake `docker` script, so every acceptance criterion is
//! checked without network access or a Docker daemon:
//!
//! * reply gating matrix (public vs private, mention, reply, command,
//!   trigger, no title heuristic);
//! * owner bootstrap, private default-deny, admin commands;
//! * scoped-settings precedence (global pins, restrict-only keys, env wins);
//! * mount isolation of the per-command container;
//! * idle reset (containers removed, folder kept) and `/reset`;
//! * Docker-default execution and refusals that name the backend;
//! * agreement accept / decline / version bump;
//! * Markdown rendering, fence balancing, plain-text fallback;
//! * inbound and outbound attachments (including the 50 MB refusal);
//! * the pseudonymous, consent-gated, redacted question log;
//! * retention cleanup; Guest Mode; inline mode off by default.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use formal_ai::telegram_bot::access::{
    self, Addressed, BotIdentity, ChatKind, EntityUser, GateInput, MessageEntity,
};
use formal_ai::telegram_bot::agreement::{self, ConsentState};
use formal_ai::telegram_bot::attachments;
use formal_ai::telegram_bot::question_log;
use formal_ai::telegram_bot::sandbox::{self, SandboxJob, SnippetLanguage};
use formal_ai::telegram_bot::settings::{BotSettings, RawSettings, SandboxRunner, env_name};
use formal_ai::telegram_bot::workspace::{self, Conversation, INBOX_DIR, scope_id};
use formal_ai::telegram_bot::{ApiError, BotApi, TelegramBot};
use serde_json::{Value, json};

const BOT_ID: i64 = 999;
const OWNER: i64 = 1_001;
const STRANGER: i64 = 2_002;
const NOW: u64 = 1_800_000_000;
const DAY: u64 = 86_400;

/// Recording Bot API double.
#[derive(Default)]
struct FakeApi {
    calls: Vec<(String, Value)>,
    documents: Vec<(i64, String, Vec<u8>)>,
    downloads: HashMap<String, Vec<u8>>,
    reject_html: bool,
    next_message_id: i64,
}

impl FakeApi {
    fn sent(&self, method: &str) -> Vec<&Value> {
        self.calls
            .iter()
            .filter(|(name, _)| name == method)
            .map(|(_, body)| body)
            .collect()
    }

    fn texts(&self) -> Vec<String> {
        self.calls
            .iter()
            .filter(|(name, _)| name == "sendMessage" || name == "editMessageText")
            .filter_map(|(_, body)| body.get("text").and_then(Value::as_str))
            .map(str::to_owned)
            .collect()
    }

    fn all_text(&self) -> String {
        self.texts().join("\n---\n")
    }
}

impl BotApi for FakeApi {
    fn call(&mut self, method: &str, body: &Value) -> Result<Value, ApiError> {
        self.calls.push((method.to_owned(), body.clone()));
        match method {
            "getMe" => Ok(json!({
                "id": BOT_ID, "is_bot": true, "username": "formal_ai_bot",
                "supports_guest_queries": true
            })),
            "sendMessage" | "editMessageText" => {
                if self.reject_html && body.get("parse_mode").is_some() {
                    return Err(ApiError {
                        description: String::from("Bad Request: can't parse entities"),
                        from_telegram: true,
                    });
                }
                self.next_message_id += 1;
                Ok(json!({"message_id": self.next_message_id}))
            }
            "getFile" => {
                let id = body["file_id"].as_str().unwrap_or_default();
                Ok(json!({"file_id": id, "file_path": format!("documents/{id}")}))
            }
            _ => Ok(json!(true)),
        }
    }

    fn download(
        &mut self,
        file_path: &str,
        destination: &Path,
        max_bytes: u64,
    ) -> Result<(), ApiError> {
        let id = file_path.trim_start_matches("documents/");
        let bytes = self
            .downloads
            .get(id)
            .cloned()
            .ok_or_else(|| ApiError::transport("no such file"))?;
        if bytes.len() as u64 > max_bytes {
            return Err(ApiError::transport("too large"));
        }
        std::fs::write(destination, bytes).map_err(|error| ApiError::transport(error.to_string()))
    }

    fn send_document(
        &mut self,
        chat_id: i64,
        path: &Path,
        file_name: &str,
        _caption: &str,
        _reply_to: Option<i64>,
    ) -> Result<(), ApiError> {
        let bytes = std::fs::read(path).map_err(|error| ApiError::transport(error.to_string()))?;
        self.documents.push((chat_id, file_name.to_owned(), bytes));
        Ok(())
    }

    fn sleep(&mut self, _duration: Duration) {}
}

/// A temp folder with a fake `docker` that logs every call and runs
/// `docker run ... bash -lc <line>` on the host, with `/workspace` rewritten
/// to the single mounted host folder.
struct Fixture {
    root: PathBuf,
    docker: PathBuf,
    docker_log: PathBuf,
    clock: Arc<AtomicU64>,
}

impl Fixture {
    fn new(tag: &str) -> Self {
        let root =
            std::env::temp_dir().join(format!("formal-ai-issue-1677-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let docker = root.join("fake-docker.sh");
        let docker_log = root.join("docker.log");
        let script = format!(
            r#"#!/usr/bin/env bash
printf '%s\n' "$*" >> '{log}'
case "$1" in
  info) echo 27.0.0; exit 0 ;;
  image|pull|rm) exit 0 ;;
  ps) echo cafe0001; exit 0 ;;
  run)
    host=""; prev=""
    for arg in "$@"; do
      if [ "$prev" = "--volume" ]; then host="${{arg%:/workspace}}"; fi
      prev="$arg"
    done
    line="${{@: -1}}"
    line="${{line//\/workspace/$host}}"
    exec bash -c "$line" ;;
esac
exit 1
"#,
            log = docker_log.display()
        );
        std::fs::write(&docker, script).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&docker, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        Self {
            root,
            docker,
            docker_log,
            clock: Arc::new(AtomicU64::new(NOW)),
        }
    }

    fn state(&self) -> PathBuf {
        self.root.join("state")
    }

    fn settings(&self) -> BotSettings {
        let mut settings = BotSettings::defaults(self.state());
        settings.sandbox_docker = self.docker.display().to_string();
        settings.owner_id = Some(OWNER);
        settings
    }

    fn bot(&self, settings: BotSettings) -> TelegramBot<FakeApi> {
        let mut bot = TelegramBot::new(FakeApi::default(), settings);
        let clock = Arc::clone(&self.clock);
        bot.clock = Box::new(move || clock.load(Ordering::SeqCst));
        bot.connect().unwrap();
        bot.api.calls.clear();
        bot
    }

    fn docker_calls(&self) -> String {
        std::fs::read_to_string(&self.docker_log).unwrap_or_default()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn private(user: i64, text: &str) -> Value {
    json!({"update_id": 1, "message": {
        "message_id": 10, "date": 0,
        "from": {"id": user, "is_bot": false, "first_name": "U"},
        "chat": {"id": user, "type": "private"},
        "text": text
    }})
}

fn command(user: i64, chat: i64, kind: &str, text: &str) -> Value {
    let name_len = text.split_whitespace().next().unwrap_or_default().len();
    json!({"update_id": 2, "message": {
        "message_id": 11, "date": 0,
        "from": {"id": user, "is_bot": false, "first_name": "U"},
        "chat": {"id": chat, "type": kind},
        "text": text,
        "entities": [{"type": "bot_command", "offset": 0, "length": name_len}]
    }})
}

fn agree(bot: &mut TelegramBot<FakeApi>, user: i64, version: &str, accept: bool) {
    bot.handle_update(&json!({"update_id": 3, "callback_query": {
        "id": "cb", "from": {"id": user, "is_bot": false, "first_name": "U"},
        "data": agreement::callback_data(version, accept),
        "message": {"message_id": 5, "date": 0, "chat": {"id": user, "type": "private"}}
    }}));
}

fn mention(text: &str) -> MessageEntity {
    MessageEntity {
        kind: String::from("mention"),
        offset: 0,
        length: text.split_whitespace().next().unwrap_or_default().len(),
        user: None,
    }
}

// ---------------------------------------------------------------- gating

#[test]
fn reply_gating_matrix() {
    let bot = BotIdentity {
        id: Some(BOT_ID),
        username: Some(String::from("formal_ai_bot")),
        supports_guest_queries: true,
    };
    let gate = |chat: ChatKind,
                text: &str,
                entities: &[MessageEntity],
                reply_to: Option<(Option<i64>, bool)>,
                triggers: &[String]| {
        access::addressed(
            &GateInput {
                chat,
                text,
                entities,
                reply_to,
            },
            &bot,
            triggers,
        )
    };
    let none: &[String] = &[];
    let command_entity = |text: &str| MessageEntity {
        kind: String::from("bot_command"),
        offset: 0,
        length: text.len(),
        user: None,
    };
    // Private chats are always addressed (the access rules decide).
    assert_eq!(
        gate(ChatKind::Private, "hi", &[], None, none),
        Addressed::Private
    );
    for public in [ChatKind::Group, ChatKind::Supergroup, ChatKind::Channel] {
        assert_eq!(
            gate(public, "hello everyone", &[], None, none),
            Addressed::No
        );
        let text = "@formal_ai_bot hi";
        assert_eq!(
            gate(public, text, &[mention(text)], None, none),
            Addressed::Mention
        );
        let other = "@other_bot hi";
        assert_eq!(
            gate(public, other, &[mention(other)], None, none),
            Addressed::No
        );
        let text_mention = MessageEntity {
            kind: String::from("text_mention"),
            offset: 0,
            length: 3,
            user: Some(EntityUser { id: BOT_ID }),
        };
        assert_eq!(
            gate(public, "Bot hi", &[text_mention], None, none),
            Addressed::Mention
        );
        assert_eq!(
            gate(public, "/help", &[command_entity("/help")], None, none),
            Addressed::Command
        );
        assert_eq!(
            gate(
                public,
                "/help@formal_ai_bot",
                &[command_entity("/help@formal_ai_bot")],
                None,
                none
            ),
            Addressed::Command
        );
        assert_eq!(
            gate(
                public,
                "/help@other_bot",
                &[command_entity("/help@other_bot")],
                None,
                none
            ),
            Addressed::No
        );
        assert_eq!(
            gate(public, "more", &[], Some((Some(BOT_ID), true)), none),
            Addressed::Reply
        );
        assert_eq!(
            gate(public, "more", &[], Some((Some(5), true)), none),
            Addressed::No
        );
        assert_eq!(
            gate(public, "more", &[], Some((Some(OWNER), false)), none),
            Addressed::No
        );
        let triggers = vec![String::from("(?i)^formal")];
        assert_eq!(
            gate(public, "Formal question", &[], None, &triggers),
            Addressed::Trigger
        );
        assert_eq!(
            gate(public, "Formal question", &[], None, none),
            Addressed::No
        );
    }
    // Trigger patterns are empty by default.
    assert!(BotSettings::defaults("/tmp/unused").triggers.is_empty());
}

#[test]
fn public_chat_titles_no_longer_trigger_replies_and_bots_are_ignored() {
    let fixture = Fixture::new("title");
    let mut bot = fixture.bot(fixture.settings());
    bot.handle_update(&json!({"update_id": 1, "message": {
        "message_id": 1, "date": 0, "from": {"id": OWNER, "is_bot": false, "first_name": "O"},
        "chat": {"id": -100_1, "type": "supergroup", "title": "formal-ai"},
        "text": "Write me hello world program in Rust"
    }}));
    bot.handle_update(&json!({"update_id": 2, "channel_post": {
        "message_id": 2, "date": 0,
        "chat": {"id": -100_2, "type": "channel", "title": "formal-ai news"},
        "text": "formal-ai release notes"
    }}));
    bot.handle_update(&json!({"update_id": 3, "message": {
        "message_id": 3, "date": 0, "from": {"id": 7, "is_bot": true, "first_name": "B"},
        "chat": {"id": -100_1, "type": "supergroup"},
        "text": "@formal_ai_bot ping",
        "entities": [{"type": "mention", "offset": 0, "length": 14}]
    }}));
    assert!(
        bot.api.calls.is_empty(),
        "unexpected calls: {:?}",
        bot.api.calls
    );
}

// ---------------------------------------------------------------- roles

#[test]
fn owner_bootstrap_private_deny_and_admin_commands() {
    let fixture = Fixture::new("roles");
    let mut settings = fixture.settings();
    settings.owner_id = None;
    let mut bot = fixture.bot(settings);

    bot.handle_update(&private(OWNER, "hello"));
    assert!(bot.api.all_text().contains("You are now the owner"));
    assert_eq!(bot.roles.owner, Some(OWNER));

    // Private chats are denied by default (silently).
    bot.api.calls.clear();
    bot.handle_update(&private(STRANGER, "hello"));
    assert!(
        bot.api.calls.is_empty(),
        "stranger got: {:?}",
        bot.api.calls
    );

    agree(&mut bot, OWNER, "1", true);
    bot.handle_update(&command(OWNER, OWNER, "private", "/admin add 3003"));
    assert!(bot.roles.admins.contains(&3_003));
    bot.handle_update(&command(OWNER, OWNER, "private", "/allow 2002"));
    assert!(bot.roles.allowed.contains(&STRANGER));

    // The allowed user now reaches the agreement step.
    bot.api.calls.clear();
    bot.handle_update(&private(STRANGER, "hello"));
    let keyboard = bot.api.sent("sendMessage")[0]["reply_markup"].to_string();
    assert!(keyboard.contains("agreement:1:accept"), "{keyboard}");

    // Only the owner manages admins.
    agree(&mut bot, STRANGER, "1", true);
    bot.api.calls.clear();
    bot.handle_update(&command(STRANGER, STRANGER, "private", "/admin add 4004"));
    assert!(bot.api.all_text().contains("Only the owner"));
    assert!(!bot.roles.admins.contains(&4_004));

    // Roles persist across restarts.
    let reloaded = access::RoleStore::load(&fixture.state().join("roles.lino"));
    assert_eq!(reloaded.owner, Some(OWNER));
    assert!(reloaded.admins.contains(&3_003));
}

// ---------------------------------------------------------------- settings

#[test]
fn scoped_settings_precedence() {
    let global = BotSettings::defaults("/tmp/unused-state");
    let (raw, problems) = RawSettings::parse(
        "owner_id \"5\"\nsandbox.docker \"/bin/evil\"\nexecution.enabled \"false\"\nsandbox.timeout_seconds \"600\"\ntriggers \"(?i)^hey\"\nidle\n",
    );
    assert_eq!(problems.len(), 1, "malformed line reported: {problems:?}");
    let scoped = global.scoped(&raw);
    assert_eq!(scoped.owner_id, None, "owner_id is pinned globally");
    assert_eq!(
        scoped.sandbox_docker, global.sandbox_docker,
        "unsafe key pinned"
    );
    assert!(!scoped.execution_enabled, "restricting is allowed");
    assert_eq!(scoped.sandbox_timeout_seconds, 60, "relaxing is refused");
    assert_eq!(scoped.triggers, vec![String::from("(?i)^hey")]);
    assert!(
        scoped
            .problems
            .iter()
            .any(|p| p.contains("pinned globally"))
    );
    assert!(
        scoped
            .problems
            .iter()
            .any(|p| p.contains("may only be restricted"))
    );

    // A conversation cannot re-enable what the operator disabled.
    let mut strict = global.clone();
    strict.execution_enabled = false;
    let (raw, _) = RawSettings::parse("execution.enabled \"true\"\n");
    assert!(!strict.scoped(&raw).execution_enabled);

    // Environment beats the global file, which beats the defaults.
    let fixture = Fixture::new("settings");
    std::fs::create_dir_all(fixture.state()).unwrap();
    std::fs::write(
        fixture.state().join("settings.lino"),
        "sandbox.timeout_seconds \"30\"\nsandbox.memory \"1g\"\n",
    )
    .unwrap();
    let state = fixture.state().display().to_string();
    let timeout_env = env_name("sandbox.timeout_seconds");
    let state_env = env_name("state_dir");
    let memory_env = env_name("sandbox.memory");
    assert_eq!(timeout_env, "FORMAL_AI_TELEGRAM_SANDBOX_TIMEOUT_SECONDS");
    let settings = BotSettings::global(&|name| {
        if name == state_env {
            Some(state.clone())
        } else if name == timeout_env {
            Some(String::from("5"))
        } else if name == memory_env {
            // compose passes `${VAR:-}`: empty means unset.
            Some(String::new())
        } else {
            None
        }
    });
    assert_eq!(settings.sandbox_timeout_seconds, 5);
    assert_eq!(
        settings.sandbox_memory, "1g",
        "empty env must not clobber the file"
    );

    // The per-chat file is picked up by the bot.
    let bot = fixture.bot(fixture.settings());
    let chat = -100_77;
    let file = workspace::conversations_dir(&fixture.state())
        .join(scope_id(chat))
        .join("settings.lino");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "triggers \"(?i)^formal\"\n").unwrap();
    assert_eq!(
        bot.settings_for_chat(chat).triggers,
        vec![String::from("(?i)^formal")]
    );
    assert!(bot.settings_for_chat(-100_78).triggers.is_empty());
}

// ---------------------------------------------------------------- sandbox

#[test]
fn per_command_container_mounts_only_the_conversation_folder() {
    let fixture = Fixture::new("mount");
    let mut settings = fixture.settings();
    settings.sandbox_memory = String::from("512m");
    settings.sandbox_cpus = String::from("1");
    let first = Conversation::open(&fixture.state(), 1).unwrap();
    let second = Conversation::open(&fixture.state(), 2).unwrap();
    assert_ne!(first.workspace, second.workspace);
    let job = SandboxJob::Snippet {
        language: SnippetLanguage::Python,
        code: String::from("print(1)"),
    };
    let plan = sandbox::plan(&settings, &first, &job, 7).unwrap();
    let args = &plan.arguments;
    let pair = |flag: &str| {
        args.iter()
            .position(|arg| arg == flag)
            .map(|index| args[index + 1].clone())
    };
    assert_eq!(args.iter().filter(|arg| *arg == "--volume").count(), 1);
    assert_eq!(
        pair("--volume").unwrap(),
        format!("{}:/workspace", first.workspace.display())
    );
    assert!(
        !args
            .iter()
            .any(|arg| arg == "-v" || arg.contains("docker.sock"))
    );
    assert!(args.iter().any(|arg| arg == "--rm"));
    assert_eq!(pair("--network").as_deref(), Some("none"));
    assert_eq!(pair("--cap-drop").as_deref(), Some("ALL"));
    assert_eq!(pair("--memory").as_deref(), Some("512m"));
    assert_eq!(pair("--memory-swap").as_deref(), Some("512m"));
    assert_eq!(pair("--cpus").as_deref(), Some("1"));
    assert_eq!(pair("--pids-limit").as_deref(), Some("256"));
    assert_eq!(plan.backend, "docker:konard/box-python:2.10.2");

    // Allowlisted images only; refusals name the backend.
    settings.sandbox_allowed_images = vec![String::from("konard/box-js:*")];
    let (backend, reason) = sandbox::plan(&settings, &first, &job, 7).unwrap_err();
    assert_eq!(backend, "docker:konard/box-python:2.10.2");
    assert!(reason.contains("allowed_images"), "{reason}");
    settings.sandbox_runner = SandboxRunner::Disabled;
    let (backend, _) = sandbox::plan(&settings, &first, &job, 7).unwrap_err();
    assert_eq!(backend, "disabled");
}

#[test]
fn execution_runs_in_docker_by_default_and_refusals_name_the_backend() {
    let defaults = BotSettings::defaults("/tmp/unused");
    assert!(defaults.execution_enabled && defaults.execution_auto_run);
    assert_eq!(defaults.sandbox_runner, SandboxRunner::Docker);
    assert!(!defaults.sandbox_network_enabled);

    let fixture = Fixture::new("exec");
    let mut bot = fixture.bot(fixture.settings());
    agree(&mut bot, OWNER, "1", true);
    bot.api.calls.clear();
    bot.handle_update(&private(OWNER, "run this\n```sh\necho $((6*7))\n```"));
    let reply = bot.api.all_text();
    assert!(reply.contains("42"), "{reply}");
    assert!(reply.contains("docker:konard/box-python:2.10.2"), "{reply}");
    let calls = fixture.docker_calls();
    assert!(calls.contains("info --format"), "{calls}");
    assert!(calls.contains("run --rm --init"), "{calls}");
    assert!(calls.contains("--network none"), "{calls}");

    // No daemon: the refusal names the backend and nothing is faked.
    let mut settings = fixture.settings();
    settings.sandbox_docker = fixture.root.join("missing-docker").display().to_string();
    let mut bot = fixture.bot(settings);
    bot.handle_update(&private(OWNER, "run this\n```sh\necho $((6*7))\n```"));
    let reply = bot.api.all_text();
    assert!(reply.contains("refused"), "{reply}");
    assert!(reply.contains("docker:konard/box-python:2.10.2"), "{reply}");
    assert!(!reply.contains("42"), "{reply}");
}

// ---------------------------------------------------------------- idle reset

#[test]
fn idle_reset_removes_containers_and_keeps_the_folder() {
    let fixture = Fixture::new("idle");
    let mut bot = fixture.bot(fixture.settings());
    let conversation = Conversation::open(&fixture.state(), OWNER).unwrap();
    std::fs::write(conversation.workspace.join("keep.txt"), "kept").unwrap();
    conversation.touch(NOW);

    bot.maintenance(NOW + 30 * 60);
    assert_eq!(conversation.last_idle_reset(), None, "not idle yet");

    bot.maintenance(NOW + 61 * 60);
    assert_eq!(conversation.last_idle_reset(), Some(NOW + 61 * 60));
    assert!(conversation.workspace.join("keep.txt").exists());
    let calls = fixture.docker_calls();
    assert!(
        calls.contains(&format!(
            "ps --all --quiet --filter label=formal-ai.telegram.scope={}",
            conversation.scope
        )),
        "{calls}"
    );
    assert!(calls.contains("rm --force cafe0001"), "{calls}");

    // Configurable: a longer window postpones the reset.
    let other = Conversation::open(&fixture.state(), 5).unwrap();
    other.touch(NOW);
    let mut settings = fixture.settings();
    settings.idle_reset_minutes = 120;
    let mut slow = fixture.bot(settings);
    slow.maintenance(NOW + 61 * 60);
    assert_eq!(other.last_idle_reset(), None);

    // `/reset` empties the playground.
    agree(&mut bot, OWNER, "1", true);
    bot.handle_update(&command(OWNER, OWNER, "private", "/reset"));
    assert!(!conversation.workspace.join("keep.txt").exists());
    assert!(conversation.workspace.is_dir());
}

// ---------------------------------------------------------------- agreement

#[test]
fn agreement_accept_decline_and_version_bump() {
    let fixture = Fixture::new("agreement");
    let mut bot = fixture.bot(fixture.settings());
    bot.handle_update(&private(OWNER, "hi"));
    let first = bot.api.sent("sendMessage")[0].clone();
    assert!(
        first["reply_markup"]
            .to_string()
            .contains("agreement:1:decline")
    );

    // Declined: messages are refused, nothing is logged.
    agree(&mut bot, OWNER, "1", false);
    bot.api.calls.clear();
    bot.handle_update(&private(OWNER, "hi again"));
    assert!(bot.api.all_text().contains("You declined"));
    assert_eq!(
        bot.consent
            .state(&agreement::subject(Some(OWNER), OWNER), "1"),
        ConsentState::Declined
    );

    // Accepted: the bot answers.
    agree(&mut bot, OWNER, "1", true);
    assert_eq!(
        bot.consent
            .state(&agreement::subject(Some(OWNER), OWNER), "1"),
        ConsentState::Accepted
    );

    // A new version asks again; a stale button is rejected.
    bot.settings.agreement_version = String::from("2");
    bot.api.calls.clear();
    bot.handle_update(&private(OWNER, "hi"));
    assert!(
        bot.api.sent("sendMessage")[0]["reply_markup"]
            .to_string()
            .contains("agreement:2:accept")
    );
    agree(&mut bot, OWNER, "1", true);
    let alert = bot
        .api
        .sent("answerCallbackQuery")
        .last()
        .cloned()
        .cloned()
        .unwrap();
    assert_eq!(alert["show_alert"], true);
    assert_eq!(
        bot.consent
            .state(&agreement::subject(Some(OWNER), OWNER), "2"),
        ConsentState::Pending
    );
    agree(&mut bot, OWNER, "2", true);
    assert_eq!(
        bot.consent
            .state(&agreement::subject(Some(OWNER), OWNER), "2"),
        ConsentState::Accepted
    );
    // Consent survives a restart.
    let reloaded = fixture.bot(bot.settings.clone());
    assert_eq!(
        reloaded
            .consent
            .state(&agreement::subject(Some(OWNER), OWNER), "2"),
        ConsentState::Accepted
    );
}

// ---------------------------------------------------------------- rendering

#[test]
fn markdown_rendering_keeps_fences_balanced_across_parts() {
    let code: String = (0..400)
        .map(|i| format!("let value_{i} = {i};\n"))
        .collect();
    let markdown = format!("**Answer** with `code`:\n\n```rust\n{code}```\n\n- done");
    let parts = formal_ai::telegram::render_bot_reply(&markdown, None, &[], true);
    assert!(parts.len() > 1, "long reply must split");
    for part in &parts {
        assert!(part.len() <= 4096);
        assert_eq!(
            part.matches("<pre>").count(),
            part.matches("</pre>").count(),
            "{part}"
        );
        assert_eq!(
            part.matches("<code").count(),
            part.matches("</code>").count(),
            "{part}"
        );
    }
    assert!(parts[0].contains("<b>Answer</b>"));
    assert_eq!(
        formal_ai::telegram::telegram_plain_from_html("<b>a</b> &lt;b&gt; <code>x</code>"),
        "a <b> x"
    );
}

#[test]
fn rejected_html_falls_back_to_plain_text() {
    let fixture = Fixture::new("plain");
    let mut bot = fixture.bot(fixture.settings());
    bot.api.reject_html = true;
    bot.handle_update(&command(OWNER, OWNER, "private", "/help"));
    let sends = bot.api.sent("sendMessage");
    assert!(sends.len() >= 2, "{sends:?}");
    let plain = sends.last().unwrap();
    assert!(plain.get("parse_mode").is_none());
    let text = plain["text"].as_str().unwrap();
    assert!(!text.contains("<b>") && !text.contains("<code>"), "{text}");
}

// ---------------------------------------------------------------- attachments

#[test]
fn inbound_attachments_are_stored_in_the_playground() {
    let fixture = Fixture::new("inbound");
    let mut bot = fixture.bot(fixture.settings());
    agree(&mut bot, OWNER, "1", true);
    bot.api
        .downloads
        .insert(String::from("F1"), b"alpha beta gamma\n".to_vec());
    bot.api.calls.clear();
    bot.handle_update(&json!({"update_id": 9, "message": {
        "message_id": 12, "date": 0,
        "from": {"id": OWNER, "is_bot": false, "first_name": "O"},
        "chat": {"id": OWNER, "type": "private"},
        "caption": "What is in this file?",
        "document": {"file_id": "F1", "file_unique_id": "u1", "file_name": "notes.txt",
                     "mime_type": "text/plain", "file_size": 17}
    }}));
    assert_eq!(bot.api.sent("getFile").len(), 1);
    let conversation = Conversation::open(&fixture.state(), OWNER).unwrap();
    let stored = conversation.workspace.join(INBOX_DIR).join("notes.txt");
    assert_eq!(
        std::fs::read_to_string(stored).unwrap(),
        "alpha beta gamma\n"
    );
    assert!(bot.api.all_text().contains("notes.txt"));

    // Over the inbound limit: refused before any download.
    bot.api.calls.clear();
    bot.handle_update(&json!({"update_id": 10, "message": {
        "message_id": 13, "date": 0,
        "from": {"id": OWNER, "is_bot": false, "first_name": "O"},
        "chat": {"id": OWNER, "type": "private"},
        "caption": "and this one",
        "document": {"file_id": "F2", "file_unique_id": "u2", "file_name": "big.bin",
                     "mime_type": "application/octet-stream", "file_size": 30_000_000}
    }}));
    assert!(bot.api.sent("getFile").is_empty());
    assert!(bot.api.all_text().contains("was not downloaded"));
}

#[test]
fn compute_and_give_me_the_file_returns_the_file() {
    let fixture = Fixture::new("outbound");
    let mut bot = fixture.bot(fixture.settings());
    agree(&mut bot, OWNER, "1", true);
    bot.handle_update(&private(
        OWNER,
        "Compute 6*7: run this\n```sh\necho $((6*7)) > answer.txt\n```\nand give me the file",
    ));
    assert_eq!(bot.api.documents.len(), 1, "{}", bot.api.all_text());
    let (chat, name, bytes) = &bot.api.documents[0];
    assert_eq!(*chat, OWNER);
    assert_eq!(name, "answer.txt");
    assert_eq!(bytes, b"42\n");

    // Without the request the file is listed, not sent.
    bot.api.documents.clear();
    bot.handle_update(&private(OWNER, "run this\n```sh\necho 1 > other.txt\n```"));
    assert!(bot.api.documents.is_empty());
    assert!(bot.api.all_text().contains("other.txt"));

    // Telegram's 50 MB bot upload limit is refused with an explanation.
    let conversation = Conversation::open(&fixture.state(), OWNER).unwrap();
    let big = conversation.workspace.join("big.bin");
    std::fs::File::create(&big)
        .unwrap()
        .set_len(51 * 1024 * 1024)
        .unwrap();
    let refusal = attachments::outbound_refusal(&bot.settings, &big, "big.bin").unwrap();
    assert!(refusal.contains("was not sent"), "{refusal}");
    bot.api.calls.clear();
    bot.handle_update(&command(OWNER, OWNER, "private", "/get big.bin"));
    assert!(bot.api.documents.is_empty());
    assert!(bot.api.all_text().contains("was not sent"));
    bot.handle_update(&command(OWNER, OWNER, "private", "/get answer.txt"));
    assert_eq!(bot.api.documents.len(), 1);
    // Paths outside the playground are refused.
    bot.handle_update(&command(OWNER, OWNER, "private", "/get ../settings.lino"));
    assert_eq!(bot.api.documents.len(), 1);
}

// ---------------------------------------------------------------- question log

#[test]
fn question_log_is_pseudonymous_consent_gated_and_redacted() {
    let fixture = Fixture::new("qlog");
    let mut bot = fixture.bot(fixture.settings());
    let log_dir = bot.settings.question_log_dir.clone();
    // Before consent nothing is logged.
    bot.handle_update(&private(OWNER, "what is 2+2? mail alice@example.com"));
    assert!(!log_dir.exists() || std::fs::read_dir(&log_dir).unwrap().next().is_none());

    agree(&mut bot, OWNER, "1", true);
    bot.handle_update(&private(OWNER, "what is 2+2? mail alice@example.com"));
    let file = question_log::log_file(&bot.settings, NOW);
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(text.contains("[email]"), "{text}");
    assert!(!text.contains("alice@example.com"), "{text}");
    assert!(!text.contains(&OWNER.to_string()), "user id leaked: {text}");
    assert!(text.contains(&scope_id(OWNER)), "{text}");
    assert!(text.contains("\"role\":\"owner\""), "{text}");

    // Disabled per configuration.
    let mut settings = fixture.settings();
    settings.question_log = false;
    assert!(!question_log::enabled(&settings));
}

// ---------------------------------------------------------------- retention

#[test]
fn retention_cleanup_deletes_idle_conversations_and_old_logs() {
    let fixture = Fixture::new("retention");
    let mut bot = fixture.bot(fixture.settings());
    assert_eq!(bot.settings.retention_days, 7);
    let stale = Conversation::open(&fixture.state(), 1).unwrap();
    stale.touch(NOW - 8 * DAY);
    let fresh = Conversation::open(&fixture.state(), 2).unwrap();
    fresh.touch(NOW - DAY);
    let log_dir = bot.settings.question_log_dir.clone();
    std::fs::create_dir_all(&log_dir).unwrap();
    let old_log = log_dir.join(format!(
        "questions-{}.jsonl",
        question_log::day_stamp(NOW - 40 * DAY)
    ));
    let new_log = log_dir.join(format!("questions-{}.jsonl", question_log::day_stamp(NOW)));
    std::fs::write(&old_log, "{}\n").unwrap();
    std::fs::write(&new_log, "{}\n").unwrap();

    bot.maintenance(NOW);
    assert!(!stale.root.exists(), "stale conversation must be deleted");
    assert!(fresh.root.exists());
    assert!(!old_log.exists());
    assert!(new_log.exists());

    // Zero disables cleanup.
    let kept = Conversation::open(&fixture.state(), 3).unwrap();
    kept.touch(NOW - 100 * DAY);
    assert!(workspace::cleanup_expired(&fixture.state(), 0, NOW).is_empty());
    assert!(kept.root.exists());
}

// ---------------------------------------------------------------- guest + inline

#[test]
fn guest_mode_answers_with_a_private_chat_handoff() {
    let fixture = Fixture::new("guest");
    let mut bot = fixture.bot(fixture.settings());
    let guest = json!({"update_id": 20, "guest_message": {
        "message_id": 1, "date": 0, "guest_query_id": "gq1",
        "from": {"id": OWNER, "is_bot": false, "first_name": "O"},
        "chat": {"id": -100_9, "type": "supergroup"},
        "text": "@formal_ai_bot what is 2+2?"
    }});
    bot.handle_update(&guest);
    let answer = bot.api.sent("answerGuestQuery")[0].clone();
    assert_eq!(answer["guest_query_id"], "gq1");
    let result = answer["result"].to_string();
    assert!(result.contains("accept the terms"), "{result}");
    assert!(
        result.contains("https://t.me/formal_ai_bot?start=guest"),
        "{result}"
    );

    agree(&mut bot, OWNER, "1", true);
    bot.api.calls.clear();
    bot.handle_update(&guest);
    let answer = bot.api.sent("answerGuestQuery")[0].clone();
    assert_eq!(answer["result"]["type"], "article");
    assert!(!answer["result"].to_string().contains("accept the terms"));

    // Inline mode is off by default.
    bot.api.calls.clear();
    bot.handle_update(&json!({"update_id": 21, "inline_query": {
        "id": "iq", "from": {"id": OWNER, "is_bot": false, "first_name": "O"},
        "query": "2+2", "offset": ""
    }}));
    assert!(bot.api.calls.is_empty());
}

// ---------------------------------------------------------------- docs

#[test]
fn every_settings_key_is_documented_with_its_environment_variable() {
    let docs = std::fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/configuration/telegram.md"),
    )
    .unwrap();
    for spec in formal_ai::telegram_bot::settings::KEYS {
        assert!(
            docs.contains(&format!("`{}`", spec.key)),
            "{} undocumented",
            spec.key
        );
        assert!(
            docs.contains(&env_name(spec.key)),
            "{} env undocumented",
            spec.key
        );
    }
    for topic in ["Guest Mode", "docker.sock", "/reset", "Accept", "50 MB"] {
        assert!(docs.contains(topic), "docs miss {topic}");
    }
}

/// Every `text::get` / `text::fill` id in the bot's sources has a seed row in
/// `data/seed/telegram-bot-messages.lino`, and every settings key has a
/// description there (R379 keeps these sentences out of Rust literals).
#[test]
fn every_bot_text_id_is_seeded() {
    use formal_ai::telegram_bot::text;
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/telegram_bot");
    let mut ids = Vec::new();
    for entry in std::fs::read_dir(&dir).unwrap() {
        let source = std::fs::read_to_string(entry.unwrap().path()).unwrap();
        for opener in ["text::get(\"", "text::fill(\"", "failure(\""] {
            for (start, _) in source.match_indices(opener) {
                let rest = &source[start + opener.len()..];
                ids.push(rest[..rest.find('"').unwrap()].to_owned());
            }
        }
        // `text::fill(` calls that rustfmt wrapped put the id on the next line.
        for (start, _) in source.match_indices("text::fill(\n") {
            let rest = source[start..].split_once('"').unwrap().1;
            ids.push(rest[..rest.find('"').unwrap()].to_owned());
        }
    }
    assert!(ids.len() > 80, "only {} ids found", ids.len());
    for id in &ids {
        assert!(text::has(id), "text id `{id}` has no seed row");
    }
    for spec in formal_ai::telegram_bot::settings::KEYS {
        assert!(
            !spec.description().is_empty(),
            "{} has no seeded description",
            spec.key
        );
    }
    assert!(text::fill("version", &[("version", "1.2.3")]).contains("1.2.3"));
}
