//! Exact scalar command aliases; additional operands retain unknown authority.
use super::{Capability, QualifiedToolAttempt};

pub(super) fn qualified_command_attempt<'a>(
    frames: &'a [QualifiedToolAttempt],
    command: &str,
    allow_description: bool,
) -> Option<&'a QualifiedToolAttempt> {
    let frame = frames.iter().rev().find(|frame| {
        frame.capability == Capability::Run
            && frame.arguments_value.as_object().is_some_and(|arguments| {
                ["command", "cmd", "script"].iter().any(|key| {
                    arguments.get(*key).and_then(serde_json::Value::as_str) == Some(command)
                })
            })
    })?;
    frame
        .arguments_value
        .as_object()
        .filter(|arguments| {
            arguments.len() == 1
                || (allow_description
                    && arguments.len() == 2
                    && arguments
                        .get("description")
                        .is_some_and(serde_json::Value::is_string))
        })
        .map(|_| frame)
}
