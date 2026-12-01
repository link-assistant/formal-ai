//! Telegram Bot API client used by the stateful bot (issue #1677).
//!
//! [`BotApi`] is the seam tests replace: every Bot API method goes through
//! [`BotApi::call`] with a JSON body, file downloads through
//! [`BotApi::download`] and document uploads through
//! [`BotApi::send_document`]. The production [`CurlBotApi`] shells out to
//! `curl` (the polling runtime's existing dependency) under
//! `bounded_process` deadlines, and reads Telegram's JSON error description
//! instead of failing opaquely so a rejected HTML message can be retried as
//! plain text.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use serde_json::Value;

use super::text;

/// Error returned by the Bot API or the transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiError {
    /// Telegram's `description`, or the transport failure.
    pub description: String,
    /// Whether the error came from Telegram (`ok: false`) rather than the
    /// transport.
    pub from_telegram: bool,
}

impl ApiError {
    #[must_use]
    pub fn transport(description: impl Into<String>) -> Self {
        Self {
            description: description.into(),
            from_telegram: false,
        }
    }

    /// Whether Telegram rejected the message formatting (HTML parse error).
    #[must_use]
    pub fn is_formatting_error(&self) -> bool {
        let lower = self.description.to_ascii_lowercase();
        self.from_telegram
            && (lower.contains("can't parse entities")
                || lower.contains("can't find end")
                || lower.contains("unsupported start tag")
                || lower.contains("unexpected end tag")
                || lower.contains("entity"))
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.description)
    }
}

impl std::error::Error for ApiError {}

/// Parse a Bot API response body into its `result`.
///
/// # Errors
/// Returns Telegram's description for `ok: false`, or a parse failure.
pub fn parse_response(body: &str) -> Result<Value, ApiError> {
    let value: Value = serde_json::from_str(body).map_err(|error| {
        ApiError::transport(text::fill(
            "invalid_response",
            &[("error", &error.to_string())],
        ))
    })?;
    if value.get("ok").and_then(Value::as_bool) == Some(true) {
        return Ok(value.get("result").cloned().unwrap_or(Value::Null));
    }
    Err(ApiError {
        description: value
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or("Telegram returned ok=false")
            .to_owned(),
        from_telegram: true,
    })
}

/// The Bot API operations the bot needs.
pub trait BotApi {
    /// Call `method` with a JSON body and return its `result`.
    ///
    /// # Errors
    /// Returns the Telegram or transport error.
    fn call(&mut self, method: &str, body: &Value) -> Result<Value, ApiError>;

    /// Download a file (the `file_path` from `getFile`) into `destination`,
    /// refusing anything larger than `max_bytes`.
    ///
    /// # Errors
    /// Returns the transport error.
    fn download(
        &mut self,
        file_path: &str,
        destination: &Path,
        max_bytes: u64,
    ) -> Result<(), ApiError>;

    /// Send `path` as a document.
    ///
    /// # Errors
    /// Returns the Telegram or transport error.
    fn send_document(
        &mut self,
        chat_id: i64,
        path: &Path,
        file_name: &str,
        caption: &str,
        reply_to: Option<i64>,
    ) -> Result<(), ApiError>;

    /// Pause between thinking edits (tests make this a no-op).
    fn sleep(&mut self, duration: Duration) {
        std::thread::sleep(duration);
    }
}

/// `curl`-backed Bot API client.
#[derive(Debug, Clone)]
pub struct CurlBotApi {
    api_base: String,
    token: String,
    /// Upper bound for one ordinary request.
    pub request_timeout: Duration,
    /// Upper bound for one `getUpdates` long poll (Telegram timeout + padding).
    pub poll_timeout: Duration,
    /// Upper bound for one file transfer.
    pub transfer_timeout: Duration,
}

impl CurlBotApi {
    #[must_use]
    pub fn new(api_base: &str, token: &str, poll_timeout_seconds: u32) -> Self {
        Self {
            api_base: api_base.trim_end_matches('/').to_owned(),
            token: token.to_owned(),
            request_timeout: Duration::from_secs(30),
            poll_timeout: Duration::from_secs(u64::from(poll_timeout_seconds) + 10),
            transfer_timeout: Duration::from_secs(300),
        }
    }

    fn method_url(&self, method: &str) -> String {
        format!("{}/bot{}/{method}", self.api_base, self.token)
    }

    fn run(arguments: &[String], timeout: Duration) -> Result<(bool, String), ApiError> {
        let mut command = Command::new("curl");
        command.args(arguments);
        let output =
            crate::bounded_process::command_output(command, timeout, 8 * 1024 * 1024, 64 * 1024)
                .map_err(|error| {
                    if error.kind() == std::io::ErrorKind::NotFound {
                        ApiError::transport(
                            "curl is required for the Telegram bot; install curl and retry",
                        )
                    } else {
                        ApiError::transport(error.to_string())
                    }
                })?;
        let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
        if output.status.success() {
            Ok((true, stdout))
        } else {
            let stderr = String::from_utf8_lossy(&output.stderr);
            Ok((
                false,
                text::fill(
                    "curl_failed",
                    &[
                        ("status", &output.status.to_string()),
                        ("stderr", stderr.trim()),
                    ],
                ),
            ))
        }
    }
}

impl BotApi for CurlBotApi {
    fn call(&mut self, method: &str, body: &Value) -> Result<Value, ApiError> {
        let timeout = if method == "getUpdates" {
            self.poll_timeout
        } else {
            self.request_timeout
        };
        let arguments = vec![
            String::from("--silent"),
            String::from("--show-error"),
            String::from("--max-time"),
            timeout.as_secs().to_string(),
            String::from("-H"),
            String::from("content-type: application/json"),
            String::from("--data-binary"),
            body.to_string(),
            self.method_url(method),
        ];
        let (succeeded, text) = Self::run(&arguments, timeout + Duration::from_secs(5))?;
        if !succeeded {
            return Err(ApiError::transport(text));
        }
        parse_response(&text)
    }

    fn download(
        &mut self,
        file_path: &str,
        destination: &Path,
        max_bytes: u64,
    ) -> Result<(), ApiError> {
        let url = format!("{}/file/bot{}/{file_path}", self.api_base, self.token);
        let arguments = vec![
            String::from("--silent"),
            String::from("--show-error"),
            String::from("--fail"),
            String::from("--max-time"),
            self.transfer_timeout.as_secs().to_string(),
            String::from("--max-filesize"),
            max_bytes.to_string(),
            String::from("--output"),
            destination.to_string_lossy().into_owned(),
            url,
        ];
        let (succeeded, text) =
            Self::run(&arguments, self.transfer_timeout + Duration::from_secs(5))?;
        let size = std::fs::metadata(destination)
            .map(|meta| meta.len())
            .unwrap_or_default();
        if !succeeded || size > max_bytes {
            let _ = std::fs::remove_file(destination);
            return Err(ApiError::transport(if succeeded {
                String::from("downloaded file exceeds the inbound limit")
            } else {
                text
            }));
        }
        Ok(())
    }

    fn send_document(
        &mut self,
        chat_id: i64,
        path: &Path,
        file_name: &str,
        caption: &str,
        reply_to: Option<i64>,
    ) -> Result<(), ApiError> {
        let quote = |value: &str| value.replace('\\', "\\\\").replace('"', "\\\"");
        let mut arguments = vec![
            String::from("--silent"),
            String::from("--show-error"),
            String::from("--max-time"),
            self.transfer_timeout.as_secs().to_string(),
            String::from("--form-string"),
            format!("chat_id={chat_id}"),
            String::from("--form-string"),
            format!("caption={caption}"),
            String::from("-F"),
            format!(
                "document=@\"{}\";filename=\"{}\"",
                quote(&path.to_string_lossy()),
                quote(file_name)
            ),
        ];
        if let Some(message_id) = reply_to {
            arguments.push(String::from("--form-string"));
            arguments.push(format!(
                "reply_parameters={}",
                serde_json::json!({"message_id": message_id, "allow_sending_without_reply": true})
            ));
        }
        arguments.push(self.method_url("sendDocument"));
        let (succeeded, text) =
            Self::run(&arguments, self.transfer_timeout + Duration::from_secs(5))?;
        if !succeeded {
            return Err(ApiError::transport(text));
        }
        parse_response(&text).map(|_| ())
    }
}
