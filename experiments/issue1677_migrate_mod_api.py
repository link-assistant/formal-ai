import sys
sys.path.insert(0, sys.argv[1])
from issue1677_migrate_library import apply
apply('rust/src/telegram_bot/mod.rs', [
('''            crate::diagnostic!("error";
                "telegram-bot: Guest Mode is off for this bot (getMe supports_guest_queries=false); \\
                 mentions in chats the bot has not joined are not delivered. Enable it in BotFather. \\
                 Falling back to the membership flow.");''',
'''            crate::diagnostic!("error"; "{}", say("guest_mode_off", &[]));'''),
('''use access::{BotIdentity, RoleStore};''', '''use access::{BotIdentity, RoleStore};

/// Render the bot's English template `telegram_bot_<name>` from the response
/// seed (`data/seed/multilingual-responses-telegram-bot.lino`), filling each
/// `{slot}` from `values`. User-facing wording lives in the seed, not in Rust
/// (R379).
#[must_use]
pub fn say(name: &str, values: &[(&str, &str)]) -> String {
    crate::seed::report_text(&format!("telegram_bot_{name}"), values)
}'''),
], [("guest_mode_off", "telegram-bot: Guest Mode is off for this bot (getMe supports_guest_queries=false); mentions in chats the bot has not joined are not delivered. Enable it in BotFather. Falling back to the membership flow.")], '/tmp/botrecords.txt')
apply('rust/src/telegram_bot/api.rs', [
('''.map_err(|error| ApiError::transport(format!("invalid Bot API response: {error}")))?;''',
'''.map_err(|error| {
            ApiError::transport(super::say(
                "api_invalid_response",
                &[("error", &error.to_string())],
            ))
        })?;'''),
('''                format!("curl exited with {}: {}", output.status, stderr.trim()),''',
'''                super::say(
                    "api_curl_failed",
                    &[
                        ("status", &output.status.to_string()),
                        ("stderr", stderr.trim()),
                    ],
                ),'''),
], [("api_invalid_response", "invalid Bot API response: {error}"), ("api_curl_failed", "curl exited with {status}: {stderr}")], '/tmp/botrecords.txt')
