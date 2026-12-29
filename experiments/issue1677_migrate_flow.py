import sys
sys.path.insert(0, sys.argv[1])
from issue1677_migrate_library import apply
pairs = [
('use super::{BotApi, TelegramBot};', 'use super::{BotApi, TelegramBot, say};'),
('''        quoted.push_str("\\n…(output truncated; the full log is not kept)");
    }
    if quoted.is_empty() {
        quoted.push_str("(no output)");
    }''', '''        quoted.push_str(&say("output_truncated", &[]));
    }
    if quoted.is_empty() {
        quoted.push_str(&say("no_output", &[]));
    }'''),
('''        SandboxOutcome::Refused { backend, reason } => format!(
            "Code execution was refused by `{backend}`: {reason}\\n\\nNothing ran, so no output is reported."
        ),''', '''        SandboxOutcome::Refused { backend, reason } => say(
            "execution_refused",
            &[("backend", backend), ("reason", reason)],
        ),'''),
('''                    format!("timed out after {} ms", deadline.as_millis())''', '''                    let deadline_ms = deadline.as_millis().to_string();
                    say("timed_out", &[("deadline_ms", &deadline_ms)])'''),
('''            format!("refusing path `{relative}` outside the playground"),''', '''            say("path_outside_playground", &[("path", relative)]),'''),
('''            .ok_or_else(|| format!("no run command for `{}` programs", recipe.language))?;''', '''            .ok_or_else(|| say("no_run_command", &[("language", &recipe.language)]))?;'''),
('''                            &format!("This bot answers private messages only for allowed users. Ask the owner to run /allow {id}."),''', '''                            &say("private_denied", &[("id", &id)]),'''),
('''                        "You are now the owner of this bot: you were the first person to message it privately and no owner was configured. Set FORMAL_AI_TELEGRAM_OWNER_ID to pin the owner explicitly.",''', '''                        &say("became_owner", &[]),'''),
('''                        "You declined the terms of use, so this bot does not process your messages. Send /terms to review and accept them.",''', '''                        &say("declined_notice", &[]),'''),
('''                    "The conversation folder could not be created on the bot's host, so this message was not processed.",''', '''                    &say("conversation_unavailable", &[]),'''),
('''                    notes.push(format!(
                        "Saved `{}` to the playground as `{shown}`.",
                        file.name
                    ));''', '''                    notes.push(say(
                        "inbound_saved",
                        &[("name", &file.name), ("path", &shown)],
                    ));'''),
('''                markdown.push_str(
                    "\\n\\nNot executed: code execution is disabled here (`execution.enabled false`). Nothing is reported as verified.",
                );''', '''                markdown.push_str(&say("execution_disabled_note", &[]));'''),
('''            notes.push(format!(
                "Files in the playground: {}. Send `/get <path>` to receive one.",
                listed.join(", ")
            ));''', '''            notes.push(say("files_listed", &[("files", &listed.join(", "))]));'''),
('''            notes.push(format!(
                "{} more files were produced; use `/files` and `/get <path>`.",
                produced.len() - MAX_SENT_FILES
            ));''', '''            let more = (produced.len() - MAX_SENT_FILES).to_string();
            notes.push(say("files_more_produced", &[("count", &more)]));'''),
('''            return Some(format!(
                "`{relative}` is not a file in this conversation's playground."
            ));''', '''            return Some(say("not_a_playground_file", &[("path", relative)]));'''),
('''            Err(error) => Some(format!("`{relative}` could not be sent: {error}")),''', '''            Err(error) => Some(say(
                "send_failed",
                &[("path", relative), ("error", &error.to_string())],
            )),'''),
('''            .map_err(|error| format!("`{}` could not be fetched: {error}", file.name))?;''', '''            .map_err(|error| {
                say(
                    "fetch_failed",
                    &[("name", &file.name), ("error", &error.to_string())],
                )
            })?;'''),
('''            .ok_or_else(|| {
                format!(
                    "`{}` could not be fetched: Telegram returned no file path.",
                    file.name
                )
            })?;''', '''            .ok_or_else(|| say("fetch_no_path", &[("name", &file.name)]))?;'''),
('''                .map_err(|error| format!("`{}` could not be stored: {error}", file.name))?;''', '''                .map_err(|error| {
                    say(
                        "store_failed",
                        &[("name", &file.name), ("error", &error.to_string())],
                    )
                })?;'''),
('''            .map_err(|error| format!("`{}` could not be downloaded: {error}", file.name))?;''', '''            .map_err(|error| {
                say(
                    "download_failed",
                    &[("name", &file.name), ("error", &error.to_string())],
                )
            })?;'''),
('''                &json!({"callback_query_id": id, "text": "These terms were updated; please review the new version.", "show_alert": true}),''', '''                &json!({"callback_query_id": id, "text": say("terms_updated", &[]), "show_alert": true}),'''),
('''        let (toast, text) = if accepted {
            (
                "Accepted",
                "Thank you. The terms are accepted and I will now answer your messages. Send /terms to review or withdraw consent at any time.",
            )
        } else {
            (
                "Declined",
                "You declined the terms, so I will not process your messages or log your questions. Send /terms if you change your mind.",
            )
        };''', '''        let (toast, text) = if accepted {
            (say("accepted_toast", &[]), say("accepted_notice", &[]))
        } else {
            (say("declined_toast", &[]), say("declined_reply", &[]))
        };'''),
('''        self.send_text(chat_id, text, false, None, None);
    }

    fn handoff_markup''', '''        self.send_text(chat_id, &text, false, None, None);
    }

    fn handoff_markup'''),
('''                "text": "Continue in private chat",''', '''                "text": say("handoff_button", &[]),'''),
('''            String::from(
                "Before I can answer, please open a private chat with me (button below) and accept the terms of use.",
            )''', '''            say("guest_needs_consent", &[])'''),
('''                        markdown.push_str("\\n\\nFiles were produced in the playground; continue in a private chat and use `/get <path>` to receive them.");''', '''                        markdown.push_str(&say("guest_files_note", &[]));'''),
('''                    String::from(
                        "The conversation folder could not be created on the bot's host, so this request was not processed.",
                    )''', '''                    say("guest_conversation_unavailable", &[])'''),
('''            String::from("Open a private chat with the bot and accept the terms of use first.")''', '''            say("inline_needs_consent", &[])'''),
]
records = [
("output_truncated", "\n…(output truncated; the full log is not kept)"),
("no_output", "(no output)"),
("execution_refused", "Code execution was refused by `{backend}`: {reason}\n\nNothing ran, so no output is reported."),
("timed_out", "timed out after {deadline_ms} ms"),
("path_outside_playground", "refusing path `{path}` outside the playground"),
("no_run_command", "no run command for `{language}` programs"),
("private_denied", "This bot answers private messages only for allowed users. Ask the owner to run /allow {id}."),
("became_owner", "You are now the owner of this bot: you were the first person to message it privately and no owner was configured. Set FORMAL_AI_TELEGRAM_OWNER_ID to pin the owner explicitly."),
("declined_notice", "You declined the terms of use, so this bot does not process your messages. Send /terms to review and accept them."),
("conversation_unavailable", "The conversation folder could not be created on the bot's host, so this message was not processed."),
("inbound_saved", "Saved `{name}` to the playground as `{path}`."),
("execution_disabled_note", "\n\nNot executed: code execution is disabled here (`execution.enabled false`). Nothing is reported as verified."),
("files_listed", "Files in the playground: {files}. Send `/get <path>` to receive one."),
("files_more_produced", "{count} more files were produced; use `/files` and `/get <path>`."),
("not_a_playground_file", "`{path}` is not a file in this conversation's playground."),
("send_failed", "`{path}` could not be sent: {error}"),
("fetch_failed", "`{name}` could not be fetched: {error}"),
("fetch_no_path", "`{name}` could not be fetched: Telegram returned no file path."),
("store_failed", "`{name}` could not be stored: {error}"),
("download_failed", "`{name}` could not be downloaded: {error}"),
("terms_updated", "These terms were updated; please review the new version."),
("accepted_toast", "Accepted"),
("accepted_notice", "Thank you. The terms are accepted and I will now answer your messages. Send /terms to review or withdraw consent at any time."),
("declined_toast", "Declined"),
("declined_reply", "You declined the terms, so I will not process your messages or log your questions. Send /terms if you change your mind."),
("handoff_button", "Continue in private chat"),
("guest_needs_consent", "Before I can answer, please open a private chat with me (button below) and accept the terms of use."),
("guest_files_note", "\n\nFiles were produced in the playground; continue in a private chat and use `/get <path>` to receive them."),
("guest_conversation_unavailable", "The conversation folder could not be created on the bot's host, so this request was not processed."),
("inline_needs_consent", "Open a private chat with the bot and accept the terms of use first."),
]
apply('rust/src/telegram_bot/flow.rs', pairs, records, '/tmp/botrecords.txt')
