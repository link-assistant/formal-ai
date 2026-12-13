//! The Rust twin of the destructive-command guardrail
//! (`rust/src/agentic_coding/destructive_command_guard.rs`), tested against the
//! same cases as its JavaScript twin (`rust/tests/web/destructive-command-guard.test.mjs`):
//! composed `rm`, `rm -rf`, force pushes and tree wipes never pass the guard
//! without an explicit grant, and safe commands always pass.

use formal_ai::agentic_coding::destructive_command_guard::{
    destructive_command_granted, guard_destructive_command, is_destructive_command,
};

const NO_ENV: [(&str, &str); 0] = [];
const GRANTED_ENV: [(&str, &str); 1] = [("FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT", "true")];

#[test]
fn rm_and_rm_rf_with_a_path_are_destructive() {
    for command in [
        "rm AGENTS.md",
        "rm -rf .",
        "rm -rf /home/konard/Archive/formal-ai/docs",
        "/bin/rm -f build/",
    ] {
        assert!(is_destructive_command(command), "{command}");
    }
}

#[test]
fn other_destructive_removal_programs_are_destructive() {
    for command in [
        "unlink AGENTS.md",
        "rmdir node_modules/cache",
        "shred secrets.txt",
        "find . -name \"*.tmp\" -delete",
        "truncate -s 0 AGENTS.md",
    ] {
        assert!(is_destructive_command(command), "{command}");
    }
}

#[test]
fn forceful_git_pushes_are_destructive() {
    for command in [
        "git push --force origin main",
        "git push -f origin main",
        "git push origin +main",
        "git push --force-with-lease",
        "git push --delete origin old-branch",
    ] {
        assert!(is_destructive_command(command), "{command}");
    }
}

#[test]
fn safe_commands_stay_allowed() {
    for command in [
        "git status",
        "git push origin main",
        "ls -la",
        "git commit -m \"x\"",
        "bun test",
        "rm --help",
        "echo hello",
        // a quoted "rm" inside a harmless command is not a program
        "echo \"do not rm this\"",
    ] {
        assert!(!is_destructive_command(command), "{command}");
    }
}

#[test]
fn destructive_commands_are_blocked_without_a_grant() {
    for command in [
        "rm AGENTS.md",
        "rm -rf .",
        "rm -rf /",
        "git push --force origin main",
        "git push -f origin main",
    ] {
        assert_eq!(
            guard_destructive_command(command, &NO_ENV),
            Some("policy:destructive_command_blocked"),
            "{command}"
        );
    }
}

#[test]
fn safe_and_empty_commands_pass_without_a_grant() {
    for command in ["git status", "ls -la", "", "  "] {
        assert_eq!(
            guard_destructive_command(command, &NO_ENV),
            None,
            "{command}"
        );
    }
}

#[test]
fn destructive_commands_pass_only_with_an_explicit_grant() {
    assert_eq!(
        guard_destructive_command("rm AGENTS.md", &GRANTED_ENV),
        None
    );
    assert_eq!(
        guard_destructive_command("git push --force", &GRANTED_ENV),
        None
    );
    assert!(destructive_command_granted(&GRANTED_ENV));
    assert!(!destructive_command_granted(&[(
        "FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT",
        "false"
    )]));
    assert!(!destructive_command_granted(&NO_ENV));
}
