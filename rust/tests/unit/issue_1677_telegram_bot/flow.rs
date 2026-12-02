//! End-to-end bot flows over a fake Bot API and a fake `docker`
//! (issue #1677): gating, access, agreement, execution, attachments, reset.

use formal_ai::telegram_bot::flow::RESULT_FILE;
use formal_ai::telegram_bot::workspace::{Conversation, scope_identifier};
use serde_json::json;

use super::support::{
    GROUP, OWNER, STRANGER, TempDir, bot, docker_log, group, mention, private, scoped_file,
};

// ---- gating matrix -------------------------------------------------------

#[test]
fn public_chat_ignores_unaddressed_messages_even_with_a_matching_title() {
    let dir = TempDir::new("gate-title");
    let mut bot = bot(&dir);
    // The chat title contains "formal-ai": the removed title heuristic used
    // to answer here.
    bot.handle_update(&group(OWNER, "What is 2 + 2?", &json!([])));
    assert!(bot.api.calls.is_empty(), "{:?}", bot.api.methods());
}

#[test]
fn public_chat_answers_a_mention() {
    let dir = TempDir::new("gate-mention");
    let mut bot = bot(&dir);
    bot.handle_update(&mention(OWNER, "What is 2 + 2?"));
    assert!(bot.api.methods().contains(&"sendMessage"));
    assert!(bot.api.all_text().contains('4'), "{}", bot.api.all_text());
}

#[test]
fn public_chat_ignores_a_mention_of_another_bot() {
    let dir = TempDir::new("gate-other-mention");
    let mut bot = bot(&dir);
    let update = group(
        OWNER,
        "@other_bot What is 2 + 2?",
        &json!([{"type": "mention", "offset": 0, "length": 10}]),
    );
    bot.handle_update(&update);
    assert!(bot.api.calls.is_empty());
}

#[test]
fn public_chat_answers_replies_to_the_bot_only() {
    let dir = TempDir::new("gate-reply");
    let mut bot = bot(&dir);
    let mut update = group(OWNER, "And 3 + 3?", &json!([]));
    update["message"]["reply_to_message"] =
        json!({"message_id": 5, "from": {"id": 999, "is_bot": true}});
    bot.handle_update(&update);
    assert!(
        bot.api.calls.is_empty(),
        "a reply to another bot is ignored"
    );
    update["message"]["reply_to_message"] =
        json!({"message_id": 5, "from": {"id": 4242, "is_bot": true}});
    bot.handle_update(&update);
    assert!(bot.api.methods().contains(&"sendMessage"));
}

#[test]
fn public_chat_answers_own_commands_only() {
    let dir = TempDir::new("gate-command");
    let mut bot = bot(&dir);
    let other = group(
        OWNER,
        "/help@other_bot",
        &json!([{"type": "bot_command", "offset": 0, "length": 15}]),
    );
    bot.handle_update(&other);
    assert!(bot.api.calls.is_empty());
    let own = group(
        OWNER,
        "/help@formal_ai_bot",
        &json!([{"type": "bot_command", "offset": 0, "length": 19}]),
    );
    bot.handle_update(&own);
    assert!(bot.api.all_text().contains("/run"));
}

#[test]
fn per_chat_trigger_patterns_are_empty_by_default_and_opt_in() {
    let dir = TempDir::new("gate-trigger");
    let mut bot = bot(&dir);
    assert!(bot.settings.triggers.is_empty());
    bot.handle_update(&group(OWNER, "formal: What is 2 + 2?", &json!([])));
    assert!(bot.api.calls.is_empty());
    scoped_file(&dir, GROUP, "triggers \"^formal:\"\n");
    bot.handle_update(&group(OWNER, "formal: What is 2 + 2?", &json!([])));
    assert!(bot.api.methods().contains(&"sendMessage"));
}

#[test]
fn other_bots_are_never_answered() {
    let dir = TempDir::new("gate-bot");
    let mut bot = bot(&dir);
    let mut update = mention(OWNER, "hi");
    update["message"]["from"]["is_bot"] = json!(true);
    bot.handle_update(&update);
    assert!(bot.api.calls.is_empty());
}

#[test]
fn public_access_can_be_turned_off_except_for_privileged_users() {
    let dir = TempDir::new("gate-public-off");
    let mut bot = bot(&dir);
    bot.settings.public_allowed = false;
    bot.consent
        .record(&format!("user:{STRANGER}"), "1", true, 1);
    bot.handle_update(&mention(STRANGER, "What is 2 + 2?"));
    assert!(bot.api.calls.is_empty());
    bot.handle_update(&mention(OWNER, "What is 2 + 2?"));
    assert!(bot.api.methods().contains(&"sendMessage"));
}

// ---- private access, owner and admins -------------------------------------

#[test]
fn private_chats_are_denied_by_default_and_silent() {
    let dir = TempDir::new("private-deny");
    let mut bot = bot(&dir);
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    assert!(bot.api.calls.is_empty());
    bot.settings.deny_notice = true;
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    assert!(
        bot.api.all_text().contains("/allow 2"),
        "{}",
        bot.api.all_text()
    );
}

#[test]
fn the_owner_can_allow_a_private_user() {
    let dir = TempDir::new("private-allow");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/allow 2"));
    assert!(bot.roles.allowed.contains(&STRANGER));
    bot.api.calls.clear();
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    // Allowed, but the agreement comes first.
    let sent = bot.api.find("sendMessage").expect("agreement");
    assert!(sent["reply_markup"]["inline_keyboard"].is_array());
    // Ordinary users cannot allow others.
    bot.handle_update(&private(STRANGER, "/allow 3"));
    assert!(!bot.roles.allowed.contains(&3));
}

#[test]
fn the_first_private_user_bootstraps_as_owner_when_none_is_configured() {
    let dir = TempDir::new("private-bootstrap");
    let mut bot = bot(&dir);
    bot.settings.owner_id = None;
    bot.handle_update(&private(7, "hello"));
    assert_eq!(bot.roles.owner, Some(7));
    assert!(bot.api.all_text().contains("owner"));
    bot.api.calls.clear();
    bot.handle_update(&private(8, "hello"));
    assert!(bot.api.calls.is_empty(), "the second stranger is denied");
    // Persisted across restarts.
    let reloaded =
        formal_ai::telegram_bot::access::RoleStore::load(&dir.0.join("state").join("roles.lino"));
    assert_eq!(reloaded.owner, Some(7));
}

#[test]
fn admins_are_granted_and_revoked_by_the_owner_only() {
    let dir = TempDir::new("admins");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/admin add 5"));
    assert!(bot.roles.admins.contains(&5));
    bot.handle_update(&private(OWNER, "/admins"));
    assert!(bot.api.all_text().contains("`5`") || bot.api.all_text().contains('5'));
    bot.consent.record("user:5", "1", true, 1);
    bot.handle_update(&private(5, "/admin add 6"));
    assert!(!bot.roles.admins.contains(&6), "admins cannot grant admin");
    bot.handle_update(&private(OWNER, "/admin remove 5"));
    assert!(!bot.roles.admins.contains(&5));
}

// ---- settings through commands ------------------------------------------

#[test]
fn global_settings_are_owner_or_admin_only_and_unsafe_keys_stay_pinned() {
    let dir = TempDir::new("set");
    let mut bot = bot(&dir);
    bot.settings.private_allowed = true;
    bot.consent
        .record(&format!("user:{STRANGER}"), "1", true, 1);
    bot.handle_update(&private(STRANGER, "/set global sandbox.timeout_seconds 5"));
    assert_eq!(bot.settings.sandbox_timeout_seconds, 60);
    assert!(bot.api.all_text().contains("Only the owner"));
    bot.handle_update(&private(STRANGER, "/set sandbox.image evil/image"));
    assert!(bot.api.all_text().contains("pinned globally"));
    bot.handle_update(&private(OWNER, "/set global sandbox.timeout_seconds 5"));
    assert_eq!(bot.settings.sandbox_timeout_seconds, 5);
    let global = std::fs::read_to_string(bot.settings.global_file()).unwrap();
    assert!(global.contains("sandbox.timeout_seconds"));
    // A conversation may restrict, not relax.
    bot.handle_update(&private(STRANGER, "/set sandbox.timeout_seconds 500"));
    assert_eq!(bot.settings_for_chat(STRANGER).sandbox_timeout_seconds, 5);
    bot.handle_update(&private(STRANGER, "/set sandbox.timeout_seconds 2"));
    assert_eq!(bot.settings_for_chat(STRANGER).sandbox_timeout_seconds, 2);
}

#[test]
fn group_members_need_chat_admin_rights_to_change_chat_settings() {
    let dir = TempDir::new("set-group");
    let mut bot = bot(&dir);
    bot.consent
        .record(&format!("user:{STRANGER}"), "1", true, 1);
    let command = |user| {
        group(
            user,
            "/set triggers ^bot:",
            &json!([{"type": "bot_command", "offset": 0, "length": 4}]),
        )
    };
    // The fake getChatMember answers `true`, which has no admin status.
    bot.handle_update(&command(STRANGER));
    assert!(bot.settings_for_chat(GROUP).triggers.is_empty());
    bot.handle_update(&command(OWNER));
    assert_eq!(
        bot.settings_for_chat(GROUP).triggers,
        vec![String::from("^bot:")]
    );
}

// ---- agreement ------------------------------------------------------------

fn callback(user: i64, data: &str) -> serde_json::Value {
    json!({"update_id": 9, "callback_query": {
        "id": "cb1", "from": {"id": user, "is_bot": false}, "data": data,
        "message": {"message_id": 77, "chat": {"id": user, "type": "private"}}
    }})
}

#[test]
fn agreement_accept_decline_and_versioning() {
    use formal_ai::telegram_bot::agreement::{ConsentState, callback_data};
    let dir = TempDir::new("agreement");
    let mut bot = bot(&dir);
    bot.settings.private_allowed = true;
    let subject = format!("user:{STRANGER}");

    // Pending: the question is not processed; the agreement is sent.
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    let sent = bot.api.find("sendMessage").unwrap().clone();
    assert!(sent["reply_markup"]["inline_keyboard"][0].is_array());
    assert!(!bot.api.all_text().contains("= 4"));

    // Decline: processing is refused.
    bot.handle_update(&callback(STRANGER, &callback_data("1", false)));
    assert_eq!(bot.consent.state(&subject, "1"), ConsentState::Declined);
    bot.api.calls.clear();
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    assert!(bot.api.all_text().contains("declined"));

    // Accept: processed, and persisted.
    bot.handle_update(&callback(STRANGER, &callback_data("1", true)));
    assert_eq!(bot.consent.state(&subject, "1"), ConsentState::Accepted);
    assert!(bot.api.methods().contains(&"editMessageReplyMarkup"));
    bot.api.calls.clear();
    bot.handle_update(&private(STRANGER, "What is 2 + 2?"));
    assert!(bot.api.find("sendMessage").unwrap()["reply_markup"].is_null());

    // A new version asks again; a stale button is rejected.
    bot.settings.agreement_version = String::from("2");
    assert_eq!(bot.consent.state(&subject, "2"), ConsentState::Pending);
    bot.api.calls.clear();
    bot.handle_update(&callback(STRANGER, &callback_data("1", true)));
    assert_eq!(bot.consent.state(&subject, "2"), ConsentState::Pending);
    let alert = bot.api.find("answerCallbackQuery").unwrap();
    assert_eq!(alert["show_alert"], json!(true));
    let reloaded = formal_ai::telegram_bot::agreement::ConsentStore::load(
        &dir.0.join("state").join("consent.lino"),
    );
    assert_eq!(reloaded.state(&subject, "1"), ConsentState::Accepted);
}

// ---- execution in Docker ---------------------------------------------------

#[test]
fn execution_runs_in_docker_by_default_with_the_playground_as_the_only_mount() {
    let dir = TempDir::new("exec");
    let mut bot = bot(&dir);
    bot.handle_update(&private(
        OWNER,
        "Run this:\n```sh\necho hello-from-sandbox\n```",
    ));
    let log = docker_log(&dir.0);
    let run = log
        .lines()
        .find(|line| line.starts_with("run "))
        .expect(&log);
    let workspace = Conversation::open(&dir.0.join("state"), OWNER)
        .unwrap()
        .workspace;
    assert_eq!(run.matches("--volume").count(), 1, "{run}");
    assert!(run.contains(&format!("--volume {}:/workspace", workspace.display())));
    assert!(run.contains("--network none"));
    assert!(run.contains("--rm"));
    assert!(run.contains("--cap-drop ALL"));
    assert!(run.contains("--pids-limit 256"));
    let text = bot.api.all_text();
    assert!(text.contains("hello-from-sandbox"), "{text}");
    assert!(text.contains("docker:konard/box-python"), "{text}");
}

#[test]
fn refusals_name_the_backend_and_never_claim_success() {
    let dir = TempDir::new("exec-refused");
    let mut bot = bot(&dir);
    bot.settings.sandbox_docker = dir.0.join("missing-docker").display().to_string();
    bot.handle_update(&private(OWNER, "Run this:\n```sh\necho hi\n```"));
    let text = bot.api.all_text();
    assert!(text.contains("refused by"), "{text}");
    assert!(text.contains("docker:konard/box-python"), "{text}");
    assert!(!text.contains("exit 0"), "{text}");

    bot.api.calls.clear();
    bot.handle_update(&private(OWNER, "/set execution.enabled false"));
    bot.handle_update(&private(OWNER, "/run echo hi"));
    assert!(
        bot.api.all_text().contains("refused by"),
        "{}",
        bot.api.all_text()
    );
}

#[test]
fn compute_and_give_me_the_file_returns_the_file() {
    let dir = TempDir::new("outbound");
    let mut bot = bot(&dir);
    bot.handle_update(&private(
        OWNER,
        "Run this and give me the file:\n```sh\necho $((6 * 7))\n```",
    ));
    let document = bot.api.documents.first().expect("a document was sent");
    assert_eq!(document.chat_id, OWNER);
    assert_eq!(document.name, RESULT_FILE);
    assert_eq!(String::from_utf8_lossy(&document.content).trim(), "42");

    // A file the program writes itself is sent as is.
    bot.handle_update(&private(
        OWNER,
        "Run this and send me the file:\n```sh\nprintf 'a,b\\n1,2\\n' > table.csv\n```",
    ));
    let document = bot.api.documents.last().unwrap();
    assert_eq!(document.name, "table.csv");
    assert_eq!(document.content, b"a,b\n1,2\n");

    // Without asking, produced files are listed with a /get hint.
    bot.handle_update(&private(OWNER, "Run this:\n```sh\necho x > other.txt\n```"));
    assert_eq!(bot.api.documents.len(), 2);
    assert!(bot.api.all_text().contains("/get"));
    bot.handle_update(&private(OWNER, "/get other.txt"));
    assert_eq!(bot.api.documents.last().unwrap().name, "other.txt");
}

#[test]
fn outbound_files_above_the_limit_are_refused_honestly() {
    let dir = TempDir::new("outbound-big");
    let mut bot = bot(&dir);
    let conversation = Conversation::open(&dir.0.join("state"), OWNER).unwrap();
    let big = std::fs::File::create(conversation.workspace.join("big.bin")).unwrap();
    big.set_len(51 * 1024 * 1024).unwrap();
    bot.handle_update(&private(OWNER, "/get big.bin"));
    assert!(bot.api.documents.is_empty());
    assert!(bot.api.all_text().contains("50"), "{}", bot.api.all_text());
    bot.handle_update(&private(OWNER, "/get ../settings.lino"));
    assert!(bot.api.documents.is_empty());
}

#[test]
fn inbound_attachments_land_in_the_playground_and_ground_the_answer() {
    let dir = TempDir::new("inbound");
    let mut bot = bot(&dir);
    bot.api.download_bytes = b"alpha,beta\n1,2\n".to_vec();
    let mut update = private(OWNER, "");
    update["message"].as_object_mut().unwrap().remove("text");
    update["message"]["caption"] = json!("What is in this file?");
    update["message"]["document"] = json!({
        "file_id": "F1", "file_unique_id": "U1", "file_name": "data.csv",
        "mime_type": "text/csv", "file_size": 15
    });
    bot.handle_update(&update);
    assert!(bot.api.methods().contains(&"getFile"));
    let workspace = Conversation::open(&dir.0.join("state"), OWNER)
        .unwrap()
        .workspace;
    let stored = std::fs::read(workspace.join("inbox").join("data.csv")).unwrap();
    assert_eq!(stored, b"alpha,beta\n1,2\n");
    assert!(
        bot.api.all_text().contains("data.csv"),
        "{}",
        bot.api.all_text()
    );

    // The program sees the file through the mount.
    bot.handle_update(&private(OWNER, "/run wc -l inbox/data.csv"));
    assert!(
        bot.api.all_text().contains("2 inbox/data.csv"),
        "{}",
        bot.api.all_text()
    );

    // Above Telegram's 20 MB getFile ceiling: refused before downloading.
    bot.api.calls.clear();
    update["message"]["document"]["file_size"] = json!(30 * 1024 * 1024);
    bot.handle_update(&update);
    assert!(!bot.api.methods().contains(&"getFile"));
    assert!(bot.api.all_text().contains("20"), "{}", bot.api.all_text());
}

// ---- playground reset ----------------------------------------------------

#[test]
fn idle_reset_removes_containers_but_keeps_the_folder() {
    let dir = TempDir::new("idle");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/run echo kept > keep.txt"));
    let conversation = Conversation::open(&dir.0.join("state"), OWNER).unwrap();
    assert!(conversation.workspace.join("keep.txt").exists());
    // Every run removes its own container afterwards; the idle reset is the
    // removal of the scope's listed containers (the fake `ps` lists one).
    let idle_removal = "rm --force fake-container-1";
    assert!(!docker_log(&dir.0).contains(idle_removal));

    // 61 minutes later (default timeout: 60).
    bot.clock = Box::new(|| 1_000_000 + 61 * 60);
    bot.handle_update(&private(OWNER, "/run cat keep.txt"));
    let log = docker_log(&dir.0);
    let listing = format!(
        "ps --all --quiet --filter label=formal-ai.telegram.scope={}",
        scope_identifier(OWNER)
    );
    let listed = log.find(&listing).expect(&log);
    let removed = log.find(idle_removal).expect(&log);
    let second_run = log.rfind("run --rm").expect(&log);
    assert!(listed < removed && removed < second_run, "{log}");
    assert_eq!(log.matches(idle_removal).count(), 1, "{log}");
    assert!(
        bot.api.all_text().contains("kept"),
        "the next turn resumes in the folder"
    );
    assert!(conversation.last_idle_reset().is_some());
}

#[test]
fn idle_reset_also_runs_from_maintenance_once_per_idle_period() {
    let dir = TempDir::new("idle-maintenance");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/files"));
    bot.maintenance(1_000_000 + 30 * 60);
    assert!(!docker_log(&dir.0).contains("rm --force"));
    bot.maintenance(1_000_000 + 61 * 60);
    assert_eq!(docker_log(&dir.0).matches("rm --force").count(), 1);
    bot.maintenance(1_000_000 + 120 * 60);
    assert_eq!(docker_log(&dir.0).matches("rm --force").count(), 1);
    assert!(
        Conversation::open(&dir.0.join("state"), OWNER)
            .unwrap()
            .workspace
            .exists()
    );
}

#[test]
fn idle_reset_can_be_disabled_or_tuned_per_conversation() {
    let dir = TempDir::new("idle-off");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/set workspace.idle_reset false"));
    bot.maintenance(1_000_000 + 600 * 60);
    assert!(!docker_log(&dir.0).contains("rm --force"));
    bot.handle_update(&private(OWNER, "/set workspace.idle_reset true"));
    bot.handle_update(&private(OWNER, "/set workspace.idle_reset_minutes 5"));
    bot.maintenance(1_000_000 + 6 * 60);
    assert!(docker_log(&dir.0).contains("rm --force"));
}

#[test]
fn reset_empties_the_folder_and_forget_deletes_it() {
    let dir = TempDir::new("reset");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/run echo 1 > a.txt"));
    let conversation = Conversation::open(&dir.0.join("state"), OWNER).unwrap();
    assert!(conversation.workspace.join("a.txt").exists());
    bot.handle_update(&private(OWNER, "/reset"));
    assert!(conversation.workspace.exists());
    assert!(!conversation.workspace.join("a.txt").exists());
    bot.handle_update(&private(OWNER, "/forget"));
    assert!(!conversation.root.exists());
}

#[test]
fn retention_cleanup_runs_from_maintenance() {
    let dir = TempDir::new("retention");
    let mut bot = bot(&dir);
    bot.handle_update(&private(OWNER, "/files"));
    let conversation = Conversation::open(&dir.0.join("state"), OWNER).unwrap();
    bot.maintenance(1_000_000 + 6 * 86_400);
    assert!(conversation.root.exists());
    bot.maintenance(1_000_000 + 7 * 86_400);
    assert!(!conversation.root.exists());
}

// ---- rendering -------------------------------------------------------------

#[test]
fn html_rejections_fall_back_to_plain_text() {
    let dir = TempDir::new("plain");
    let mut bot = bot(&dir);
    bot.api.reject_html = true;
    bot.handle_update(&private(OWNER, "/help"));
    let plain = bot
        .api
        .calls
        .iter()
        .find(|(method, body)| method == "sendMessage" && body.get("parse_mode").is_none())
        .expect("plain retry");
    let text = plain.1["text"].as_str().unwrap();
    assert!(!text.contains("<b>"), "{text}");
    assert!(text.contains("/run"));
}

// ---- Guest Mode and inline mode -------------------------------------------

#[test]
fn guest_messages_are_answered_with_answer_guest_query_and_a_handoff() {
    let dir = TempDir::new("guest");
    let mut bot = bot(&dir);
    bot.handle_update(&json!({"update_id": 3, "guest_message": {
        "message_id": 1, "date": 0, "guest_query_id": "GQ1",
        "chat": {"id": -100_999, "type": "group"},
        "from": {"id": OWNER, "is_bot": false},
        "text": "@formal_ai_bot What is 2 + 2?"
    }}));
    let call = bot.api.find("answerGuestQuery").expect("answerGuestQuery");
    assert_eq!(call["guest_query_id"], "GQ1");
    let result = &call["result"];
    assert_eq!(result["type"], "article");
    assert!(
        result["input_message_content"]["message_text"]
            .as_str()
            .unwrap()
            .contains('4')
    );
    assert_eq!(
        result["reply_markup"]["inline_keyboard"][0][0]["url"],
        "https://t.me/formal_ai_bot?start=guest"
    );
    // The guest's conversation folder is scoped to that chat.
    assert!(
        formal_ai::telegram_bot::workspace::conversations_directory(&dir.0.join("state"))
            .join(scope_identifier(-100_999))
            .exists()
    );
}

#[test]
fn guest_messages_without_consent_point_to_the_private_chat() {
    let dir = TempDir::new("guest-consent");
    let mut bot = bot(&dir);
    bot.handle_update(&json!({"update_id": 3, "guest_message": {
        "message_id": 1, "date": 0, "guest_query_id": "GQ2",
        "chat": {"id": -100_999, "type": "group"},
        "from": {"id": STRANGER, "is_bot": false},
        "text": "@formal_ai_bot What is 2 + 2?"
    }}));
    let call = bot.api.find("answerGuestQuery").unwrap();
    let text = call["result"]["input_message_content"]["message_text"]
        .as_str()
        .unwrap();
    assert!(text.contains("accept the terms"), "{text}");
    // The handoff deep link opens /start guest in private.
    bot.handle_update(&private(OWNER, "/start guest"));
    assert!(bot.api.all_text().contains("continues the request"));
}

#[test]
fn inline_mode_is_optional_and_off_by_default() {
    let dir = TempDir::new("inline");
    let mut bot = bot(&dir);
    let query = json!({"update_id": 4, "inline_query": {
        "id": "IQ1", "from": {"id": OWNER, "is_bot": false}, "query": "What is 2 + 2?", "offset": ""
    }});
    bot.handle_update(&query);
    assert!(bot.api.calls.is_empty());
    bot.settings.inline_enabled = true;
    bot.handle_update(&query);
    let call = bot
        .api
        .find("answerInlineQuery")
        .expect("answerInlineQuery");
    assert_eq!(call["results"][0]["type"], "article");
}

// ---- question log ----------------------------------------------------------

#[test]
fn question_log_is_pseudonymous_redacted_and_consent_gated() {
    use formal_ai::telegram_bot::question_log;
    let dir = TempDir::new("qlog");
    let mut bot = bot(&dir);
    if !question_log::enabled(&bot.settings) {
        // `--silent` / FORMAL_AI_SILENT in this process: logging is off by design.
        return;
    }
    bot.handle_update(&private(
        OWNER,
        "What is 2 + 2? mail me at someone@example.org",
    ));
    let path = question_log::log_file(&bot.settings, 1_000_000);
    let log = std::fs::read_to_string(&path).expect("question log");
    assert!(log.contains(&scope_identifier(OWNER)));
    assert!(log.contains("[email]"));
    assert!(!log.contains("someone@example.org"));
    assert!(!log.contains(&format!("\"{OWNER}\"")));

    // Declined users are never logged.
    bot.settings.private_allowed = true;
    bot.consent
        .record(&format!("user:{STRANGER}"), "1", false, 1);
    bot.handle_update(&private(STRANGER, "secret question"));
    assert!(
        !std::fs::read_to_string(&path)
            .unwrap()
            .contains("secret question")
    );
}

#[test]
fn natural_language_program_request_runs_in_the_sandbox_and_returns_the_file() {
    let dir = TempDir::new("nl-file");
    let mut bot = bot(&dir);
    bot.handle_update(&private(
        OWNER,
        "Write a hello world program in Python and give me the file",
    ));
    let log = docker_log(&dir.0);
    assert!(log.contains("python3 main.py"), "{log}");
    assert!(log.contains("--network none"), "{log}");
    assert!(
        bot.api
            .documents
            .iter()
            .any(|document| document.chat_id == OWNER
                && String::from_utf8_lossy(&document.content).contains("Hello")),
        "{:?} / {}",
        bot.api.documents,
        bot.api.all_text()
    );
}
