//! Issue #1668: every agentic CLI session leaves its full server log on disk by
//! default, while a plain API request stays metadata-only (issue #1592).

use std::path::PathBuf;

use formal_ai::dialog_log::capture_directory;

const CHAT: &str = "/v1/chat/completions";
const BODY: &str = r#"{"model":"formal-ai","messages":[{"role":"user","content":"Hi"}]}"#;

fn scratch() -> PathBuf {
    std::env::temp_dir().join(format!(
        "formal-ai-issue-1668-capture-{}",
        std::process::id()
    ))
}

#[test]
fn an_agentic_session_is_captured_beside_the_memory_without_an_explicit_directory() {
    let memory = scratch().join("memory.lino");
    temp_env::with_vars(
        [
            ("FORMAL_AI_DIALOG_LOG_DIR", None),
            ("FORMAL_AI_SILENT", None),
            ("FORMAL_AI_EPHEMERAL", None),
            ("FORMAL_AI_LOG_LEVEL", None),
            ("FORMAL_AI_MEMORY_PATH", Some(memory.as_os_str())),
        ],
        || {
            let session = [("x-formal-ai-dialog-id", "ses_issue_1668")];
            assert_eq!(
                capture_directory(&session, CHAT, BODY),
                Some(scratch().join("dialog-logs"))
            );
            let opencode = [("x-opencode-session", "ses_opencode_1668")];
            assert_eq!(
                capture_directory(&opencode, CHAT, BODY),
                Some(scratch().join("dialog-logs"))
            );
            assert_eq!(
                capture_directory(&[], CHAT, BODY),
                None,
                "plain API requests stay metadata-only"
            );
        },
    );
}

#[test]
fn an_explicit_directory_captures_every_dialog_and_silence_captures_none() {
    let explicit = scratch().join("explicit");
    temp_env::with_vars(
        [
            ("FORMAL_AI_DIALOG_LOG_DIR", Some(explicit.as_os_str())),
            ("FORMAL_AI_SILENT", None),
            ("FORMAL_AI_EPHEMERAL", None),
            ("FORMAL_AI_LOG_LEVEL", None),
        ],
        || assert_eq!(capture_directory(&[], CHAT, BODY), Some(explicit.clone())),
    );
    for (name, value) in [("FORMAL_AI_SILENT", "1"), ("FORMAL_AI_EPHEMERAL", "1")] {
        temp_env::with_vars(
            [("FORMAL_AI_DIALOG_LOG_DIR", None), (name, Some(value))],
            || {
                let session = [("x-formal-ai-dialog-id", "ses_issue_1668")];
                assert_eq!(capture_directory(&session, CHAT, BODY), None, "{name}");
            },
        );
    }
}

/// OpenCode 1.18 sends a custom provider its session only as the matching pair
/// `x-session-affinity` and `X-Session-Id`; that pair is a declared session,
/// while either generic header alone stays metadata-only. Twin of
/// rust/tests/web/issue-1668/opencode-session-headers.test.mjs.
#[test]
fn opencode_affinity_headers_declare_the_session() {
    let memory = scratch().join("affinity").join("memory.lino");
    temp_env::with_vars(
        [
            ("FORMAL_AI_DIALOG_LOG_DIR", None),
            ("FORMAL_AI_SILENT", None),
            ("FORMAL_AI_EPHEMERAL", None),
            ("FORMAL_AI_LOG_LEVEL", None),
            ("FORMAL_AI_MEMORY_PATH", Some(memory.as_os_str())),
        ],
        || {
            let retained = Some(scratch().join("affinity").join("dialog-logs"));
            let session = "ses_dd32c6f92ffeP7gJRKub6W19SI";
            let opencode = [("x-session-affinity", session), ("X-Session-Id", session)];
            assert_eq!(capture_directory(&opencode, CHAT, BODY), retained);
            for name in ["x-session-affinity", "X-Session-Id"] {
                assert_eq!(
                    capture_directory(&[(name, session)], CHAT, BODY),
                    None,
                    "{name}"
                );
            }
            let mismatched = [("x-session-affinity", "pool-7"), ("X-Session-Id", session)];
            assert_eq!(capture_directory(&mismatched, CHAT, BODY), None);
        },
    );
}
