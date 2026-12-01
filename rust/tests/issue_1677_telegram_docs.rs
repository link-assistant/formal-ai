//! Issue #1677: the Telegram bot's documentation and seeded texts.
//!
//! Every settings key and its environment variable is documented, and every
//! sentence the bot shows has a row in `data/seed/telegram-bot-messages.lino`
//! (R379 keeps these sentences out of Rust literals).

use std::path::Path;

use formal_ai::telegram_bot::settings::env_name;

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
