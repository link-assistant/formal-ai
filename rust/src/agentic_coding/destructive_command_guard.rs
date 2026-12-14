//! The Rust twin of `js/agentic/destructive_command_guard.mjs`: the last gate
//! before a composed shell command becomes a real `run_shell_command` call.
//!
//! A composed command that removes files or directories (`rm`, `rm -rf`,
//! `unlink`, `del`, `erase`, `rmdir`, `Remove-Item`), forcibly rewrites remote
//! history (`git push --force`, `-f`, `+refspec`, `--delete`), or wipes a tree
//! (`find … -delete`, `truncate`, `shred`) must not execute unless an explicit
//! destructive grant is present. The guardrail is the Rust twin of the seeded
//! `destructive_action_requires_confirmation` policy gate
//! (`super::solver_handlers::policy_gates`), and the planner twin of the
//! JavaScript guard called from `planShellStep`.

/// Explicit grant markers: an environment-style grant, or a request that
/// states a policy allowing removal.
const GRANT_MARKERS: [&str; 2] = [
    "FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT",
    "destructive-command-grant",
];

/// Destructive removal programs. `rm` and friends with only options and no
/// operand (`rm --help`) are harmless; anything with a path operand removes
/// something, so the operand check lives in [`is_destructive_command`].
const DESTRUCTIVE_PROGRAMS: [&str; 10] = [
    "rm",
    "rmdir",
    "unlink",
    "del",
    "erase",
    "shred",
    "srm",
    "wipe",
    "remove-item",
    "clear-recycle-bin",
];

/// `find` actions that remove or run over what they match.
const DESTRUCTIVE_FIND_ACTIONS: [&str; 5] = ["-delete", "-exec", "-execdir", "-ok", "-okdir"];

/// Programs whose destructiveness depends on having an operand.
fn removal_with_operands_only() -> [&'static str; 10] {
    DESTRUCTIVE_PROGRAMS
}

/// Whether the guard is explicitly granted. Grants come only from an
/// environment variable or an explicit marker inside the conversation, never
/// from the command text itself.
///
/// Mirrors `destructiveCommandGranted` in
/// `js/agentic/destructive_command_guard.mjs`.
pub fn destructive_command_granted(environment: &[(&str, &str)]) -> bool {
    GRANT_MARKERS.iter().any(|marker| {
        environment
            .iter()
            .any(|(name, value)| *name == *marker && value.trim().to_lowercase() == "true")
    })
}

/// Split a command line into words, honoring single and double quotes and
/// dropping `;` segment separators.
fn command_words(command: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;
    for character in command.chars() {
        if let Some(open) = quote {
            if character == open {
                quote = None;
            } else {
                current.push(character);
                started = true;
            }
            continue;
        }
        if character == '\'' || character == '"' {
            quote = Some(character);
            started = true;
            continue;
        }
        if character.is_whitespace() {
            if started {
                words.push(std::mem::take(&mut current));
                started = false;
            }
            continue;
        }
        if character == ';' {
            if started {
                words.push(std::mem::take(&mut current));
                started = false;
            }
            continue;
        }
        current.push(character);
        started = true;
    }
    if started {
        words.push(current);
    }
    words
}

/// Normalize a program token: basename, lowercased, without `.exe`.
fn program_name(word: &str) -> String {
    let name = word
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(word)
        .to_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_owned()
}

/// `git push --force`, `-f`, `--force-with-lease` aside: force flags or `+refspec`.
fn is_forceful_git_push(words: &[String]) -> bool {
    if program_name(words.first().map(String::as_str).unwrap_or("")) != "git" {
        return false;
    }
    let mut pushing = false;
    for word in words.iter().skip(1) {
        let lower = word.to_lowercase();
        if lower == "push" {
            pushing = true;
            continue;
        }
        if !pushing {
            continue;
        }
        if lower == "-f" || lower == "--force" || lower == "--force-with-lease" || lower == "-force"
        {
            return true;
        }
        if lower == "--delete" {
            return true;
        }
        if word.starts_with('+') {
            return true;
        }
        if lower.starts_with('-')
            && lower.chars().skip(1).count() >= 1
            && lower.starts_with('-')
            && !lower[1..].contains('-')
            && lower.contains('f')
        {
            return true;
        }
    }
    false
}

/// Whether any segment of the command line is a destructive removal.
///
/// Mirrors `isDestructiveCommand` in
/// `js/agentic/destructive_command_guard.mjs`.
pub fn is_destructive_command(command: &str) -> bool {
    let words = command_words(command);
    for (start, word) in words.iter().enumerate() {
        let name = program_name(word);
        if DESTRUCTIVE_PROGRAMS.contains(&name.as_str()) {
            // `rm` with only options and no operand (e.g. `rm --help`) is
            // harmless; anything with a path operand removes something.
            if removal_with_operands_only().contains(&name.as_str()) {
                let has_operand = words
                    .iter()
                    .skip(start + 1)
                    .any(|word| !word.starts_with('-'));
                if has_operand {
                    return true;
                }
                continue;
            }
            return true;
        }
        if name == "find" || name == "locate" {
            if words
                .iter()
                .skip(start + 1)
                .any(|word| DESTRUCTIVE_FIND_ACTIONS.contains(&word.to_lowercase().as_str()))
            {
                return true;
            }
        }
        if name == "truncate" {
            return true;
        }
        if name == "git" && is_forceful_git_push(&words[start..]) {
            return true;
        }
    }
    false
}

/// Guard entry point: `None` when the command is safe or a destructive grant
/// is active; the guardrail reason otherwise. The reason names the guardrail
/// so callers log and answer honestly.
///
/// Mirrors `guardDestructiveCommand` in
/// `js/agentic/destructive_command_guard.mjs`.
pub fn guard_destructive_command(
    command: &str,
    environment: &[(&str, &str)],
) -> Option<&'static str> {
    if command.trim().is_empty() {
        return None;
    }
    if !is_destructive_command(command) {
        return None;
    }
    if destructive_command_granted(environment) {
        return None;
    }
    Some("policy:destructive_command_blocked")
}
