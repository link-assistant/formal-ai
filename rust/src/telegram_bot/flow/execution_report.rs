//! Render the observed result of a sandbox run.

use sha2::{Digest, Sha256};

use super::{SandboxOutcome, say};

/// Characters of program output quoted in a reply.
const OUTPUT_QUOTE_CHARS: usize = 3_000;

fn quote_output(output: &str) -> String {
    let trimmed = output.trim_end();
    let mut quoted: String = trimmed.chars().take(OUTPUT_QUOTE_CHARS).collect();
    if quoted.len() < trimmed.len() {
        quoted.push_str(&say("output_truncated", &[]));
    }
    if quoted.is_empty() {
        quoted.push_str(&say("no_output", &[]));
    }
    quoted.replace("```", "`\u{200b}``")
}

/// Markdown report for one sandbox outcome. Never claims success that was not
/// observed: refusals name the backend and the reason, failures quote the log.
#[must_use]
pub fn execution_report(outcome: &SandboxOutcome, language: &str) -> String {
    match outcome {
        SandboxOutcome::Refused { backend, reason } => say(
            "execution_refused",
            &[("backend", backend), ("reason", reason)],
        ),
        SandboxOutcome::Finished {
            backend,
            command,
            exit_code,
            timed_out,
            output,
            elapsed,
            deadline,
            ..
        } => {
            let exit = exit_code.map_or_else(|| String::from("none"), |code| code.to_string());
            if *exit_code == Some(0) && !timed_out {
                let digest =
                    Sha256::digest(format!("{backend}\n{command}\n{exit}\n{output}").as_bytes());
                let evidence = format!("sha256:{}", crate::source_fetch::hex_lower(&digest));
                crate::telegram_runtime::render(
                    "code_execution_observed",
                    language,
                    &[
                        ("backend", backend),
                        ("exit", &exit),
                        ("elapsed_ms", &elapsed.as_millis().to_string()),
                        ("deadline_ms", &deadline.as_millis().to_string()),
                        ("output", &quote_output(output)),
                        ("evidence", &evidence),
                    ],
                )
            } else {
                let status = if *timed_out {
                    let deadline_ms = deadline.as_millis().to_string();
                    say("timed_out", &[("deadline_ms", &deadline_ms)])
                } else {
                    format!("exit {exit}")
                };
                let log = format!("{status}\n{}", quote_output(output));
                crate::telegram_runtime::render(
                    "code_execution_failed",
                    language,
                    &[("backend", backend), ("log", &log)],
                )
            }
        }
    }
}
