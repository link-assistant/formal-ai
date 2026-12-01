//! The bot's sentences as seed rows (issue #1677, R379).
//!
//! Replies, refusals, diagnostics and settings descriptions live in
//! `data/seed/telegram-bot-messages.lino`, not in Rust literals. A record is
//! looked up by `id` and its `{name}` slots are filled in one pass, so a value
//! that itself carries braces (a user's file name) is never re-filled.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::seed::{TELEGRAM_BOT_MESSAGES_LINO, fill_template_once, parse_lino};

/// Record type of one reply, refusal or diagnostic.
const RECORD_TEXT: &str = "telegram_bot_text";
/// Record type of one settings-key description.
const RECORD_SETTING: &str = "telegram_bot_setting_description";

fn table() -> &'static HashMap<(String, String), String> {
    static TABLE: OnceLock<HashMap<(String, String), String>> = OnceLock::new();
    TABLE.get_or_init(|| {
        parse_lino(TELEGRAM_BOT_MESSAGES_LINO)
            .children
            .iter()
            .filter_map(|record| {
                let kind = record.find_child_value("record_type");
                (kind == RECORD_TEXT || kind == RECORD_SETTING).then(|| {
                    (
                        (kind.to_owned(), record.find_child_value("id").to_owned()),
                        record.find_child_value("en").to_owned(),
                    )
                })
            })
            .collect()
    })
}

fn lookup(kind: &str, id: &str) -> Option<&'static String> {
    table().get(&(kind.to_owned(), id.to_owned()))
}

/// Whether the seed carries the text `id`.
#[must_use]
pub fn has(id: &str) -> bool {
    lookup(RECORD_TEXT, id).is_some()
}

/// The text `id` with no slots filled. A missing row yields its id, which a
/// test keeps from happening (`every_bot_text_id_is_seeded`).
#[must_use]
pub fn get(id: &str) -> String {
    lookup(RECORD_TEXT, id)
        .cloned()
        .unwrap_or_else(|| id.to_owned())
}

/// The text `id` with its `{name}` slots filled from `values`.
#[must_use]
pub fn fill(id: &str, values: &[(&str, &str)]) -> String {
    fill_template_once(&get(id), values)
}

/// The documented meaning of a settings key (empty for an unknown key).
#[must_use]
pub fn setting_description(key: &str) -> String {
    lookup(RECORD_SETTING, key).cloned().unwrap_or_default()
}
