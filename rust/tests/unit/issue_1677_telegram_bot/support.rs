//! Shared fixtures for the issue #1677 bot tests: a recording fake Bot API, a
//! fake `docker` executable and a throw-away state folder.

use std::path::{Path, PathBuf};

use formal_ai::telegram_bot::settings::{BotSettings, RawSettings};
use formal_ai::telegram_bot::{ApiError, BotApi, TelegramBot};
use serde_json::{Value, json};

pub const OWNER: i64 = 1;
pub const STRANGER: i64 = 2;
pub const GROUP: i64 = -100_777;

/// A temporary folder removed on drop.
pub struct TempDir(pub PathBuf);

impl TempDir {
    pub fn new(tag: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos());
        let path = std::env::temp_dir().join(format!(
            "formal-ai-1677-{tag}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&path).expect("temp dir");
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// One document the bot sent.
#[derive(Debug, Clone)]
pub struct SentDocument {
    pub chat_id: i64,
    pub name: String,
    pub content: Vec<u8>,
}

/// Records every call; answers `sendMessage` with increasing ids.
#[derive(Default)]
pub struct FakeApi {
    pub calls: Vec<(String, Value)>,
    pub documents: Vec<SentDocument>,
    /// Bytes served for `download`.
    pub download_bytes: Vec<u8>,
    /// Reject HTML messages (`parse_mode: HTML`) as Telegram does for bad markup.
    pub reject_html: bool,
    next_message_id: i64,
}

impl FakeApi {
    /// Texts of every `sendMessage` / `editMessageText`, in order.
    pub fn texts(&self) -> Vec<String> {
        self.calls
            .iter()
            .filter(|(method, _)| method == "sendMessage" || method == "editMessageText")
            .filter_map(|(_, body)| body["text"].as_str().map(str::to_owned))
            .collect()
    }

    pub fn all_text(&self) -> String {
        self.texts().join("\n---\n")
    }

    pub fn methods(&self) -> Vec<&str> {
        self.calls
            .iter()
            .map(|(method, _)| method.as_str())
            .collect()
    }

    pub fn find(&self, method: &str) -> Option<&Value> {
        self.calls
            .iter()
            .rev()
            .find(|(name, _)| name == method)
            .map(|(_, body)| body)
    }
}

impl BotApi for FakeApi {
    fn call(&mut self, method: &str, body: &Value) -> Result<Value, ApiError> {
        self.calls.push((method.to_owned(), body.clone()));
        if self.reject_html
            && [
                "/parse_mode",
                "/result/input_message_content/parse_mode",
                "/results/0/input_message_content/parse_mode",
            ]
            .iter()
            .any(|path| body.pointer(path).is_some())
        {
            return Err(ApiError {
                description: String::from(
                    "Bad Request: can't parse entities: unsupported start tag",
                ),
                from_telegram: true,
            });
        }
        match method {
            "sendMessage" | "editMessageText" => {
                self.next_message_id += 1;
                Ok(json!({"message_id": 1000 + self.next_message_id}))
            }
            "getFile" => {
                Ok(json!({"file_id": body["file_id"], "file_path": "documents/file_1.txt"}))
            }
            "getMe" => Ok(json!({
                "id": 4242, "is_bot": true, "username": "formal_ai_bot",
                "supports_guest_queries": true
            })),
            _ => Ok(json!(true)),
        }
    }

    fn download(
        &mut self,
        _file_path: &str,
        destination: &Path,
        max_bytes: u64,
    ) -> Result<(), ApiError> {
        if self.download_bytes.len() as u64 > max_bytes {
            return Err(ApiError::transport("too large"));
        }
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| ApiError::transport(error.to_string()))?;
        }
        std::fs::write(destination, &self.download_bytes)
            .map_err(|error| ApiError::transport(error.to_string()))
    }

    fn send_document(
        &mut self,
        chat_id: i64,
        path: &Path,
        file_name: &str,
        _caption: &str,
        _reply_to: Option<i64>,
    ) -> Result<(), ApiError> {
        self.documents.push(SentDocument {
            chat_id,
            name: file_name.to_owned(),
            content: std::fs::read(path).unwrap_or_default(),
        });
        Ok(())
    }

    fn sleep(&mut self, _duration: std::time::Duration) {}
}

/// Write a fake `docker` that logs its arguments to `<dir>/docker.log` and
/// runs `docker run` jobs on the host inside the mounted playground, so the
/// mount and the file round trip are real while no daemon is needed.
pub fn fake_docker(dir: &Path) -> PathBuf {
    let script = dir.join("docker");
    let log = dir.join("docker.log");
    let body = format!(
        r#"#!/usr/bin/env bash
printf '%s\n' "$*" >> '{log}'
case "$1" in
  info) echo 27.0.0 ;;
  image|pull|rm) ;;
  ps) echo fake-container-1 ;;
  run)
    volume=""; previous=""; line=""
    for argument in "$@"; do
      if [ "$previous" = "--volume" ]; then volume="$argument"; fi
      previous="$argument"; line="$argument"
    done
    host="${{volume%%:/workspace}}"
    line="${{line//\/workspace/$host}}"
    exec bash -c "$line" ;;
esac
"#,
        log = log.display()
    );
    std::fs::write(&script, body).expect("fake docker");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))
            .expect("chmod fake docker");
    }
    script
}

pub fn docker_log(dir: &Path) -> String {
    std::fs::read_to_string(dir.join("docker.log")).unwrap_or_default()
}

/// Defaults over `dir/state`, with the fake docker, an owner and the
/// agreement already accepted by `OWNER` in the fixture's membership chats.
pub fn bot(dir: &TempDir) -> TelegramBot<FakeApi> {
    let mut settings = BotSettings::defaults(dir.0.join("state"));
    settings.sandbox_docker = fake_docker(&dir.0).display().to_string();
    settings.owner_id = Some(OWNER);
    settings.thinking_animation = false;
    let mut bot = TelegramBot::new(FakeApi::default(), settings);
    bot.clock = Box::new(|| 1_000_000);
    bot.connect().expect("getMe");
    set_consent(&mut bot, OWNER, OWNER, true);
    set_consent(&mut bot, GROUP, OWNER, true);
    bot.api.calls.clear();
    bot
}

pub fn set_consent(bot: &mut TelegramBot<FakeApi>, chat: i64, user: i64, accepted: bool) {
    use formal_ai::telegram_bot::agreement::{agreement_text, revision, subject};
    let settings = bot.settings_for_chat(chat);
    let version = revision(&settings, &agreement_text(&settings));
    bot.consent
        .record(&subject(Some(user), chat), &version, accepted, 1);
}

pub fn private(user: i64, text: &str) -> Value {
    json!({"update_id": 1, "message": {
        "message_id": 10, "date": 0,
        "chat": {"id": user, "type": "private"},
        "from": {"id": user, "is_bot": false, "first_name": "U"},
        "text": text
    }})
}

pub fn group(user: i64, text: &str, entities: &Value) -> Value {
    json!({"update_id": 2, "message": {
        "message_id": 11, "date": 0,
        "chat": {"id": GROUP, "type": "supergroup", "title": "formal-ai fans"},
        "from": {"id": user, "is_bot": false, "first_name": "U"},
        "text": text, "entities": entities
    }})
}

/// A group message mentioning the bot at the start.
pub fn mention(user: i64, question: &str) -> Value {
    let text = format!("@formal_ai_bot {question}");
    group(
        user,
        &text,
        &json!([{"type": "mention", "offset": 0, "length": 14}]),
    )
}

pub fn scoped_file(dir: &TempDir, chat: i64, text: &str) {
    let path = formal_ai::telegram_bot::workspace::conversations_directory(&dir.0.join("state"))
        .join(formal_ai::telegram_bot::workspace::scope_identifier(chat))
        .join("settings.lino");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let (raw, problems) = RawSettings::parse(text);
    assert!(problems.is_empty(), "{problems:?}");
    raw.save(&path).unwrap();
}
