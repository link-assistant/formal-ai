import sys
sys.path.insert(0, sys.argv[1])
from issue1677_migrate_library import apply
R='/tmp/botrecords.txt'
apply('rust/src/telegram_bot/attachments.rs', [
('''        return Some(format!(
            "`{}` was not downloaded: inbound attachments are disabled (`attachments.inbound false`).",
            file.name
        ));''', '''        return Some(super::say("inbound_disabled", &[("name", &file.name)]));'''),
('''        return Some(format!(
            "`{}` was not downloaded: type `{}` is not in `attachments.allowed_types`.",
            file.name, file.mime_type
        ));''', '''        return Some(super::say(
            "inbound_type_refused",
            &[("name", &file.name), ("type", &file.mime_type)],
        ));'''),
('''        Some(size) if size > limit => Some(format!(
            "`{}` was not downloaded: {} exceeds the {} inbound limit.",
            file.name,
            crate::attachment_context::human_readable_size(size),
            crate::attachment_context::human_readable_size(limit)
        )),''', '''        Some(size) if size > limit => Some(super::say(
            "inbound_too_large",
            &[
                ("name", &file.name),
                ("size", &crate::attachment_context::human_readable_size(size)),
                ("limit", &crate::attachment_context::human_readable_size(limit)),
            ],
        )),'''),
('''        return Some(format!(
            "`{shown}` was not sent: outbound attachments are disabled (`attachments.outbound false`)."
        ));''', '''        return Some(super::say("outbound_disabled", &[("name", shown)]));'''),
('''        format!(
            "`{shown}` was not sent: {} exceeds the {} limit for documents Telegram bots can send. The file is still in the playground.",
            crate::attachment_context::human_readable_size(size),
            crate::attachment_context::human_readable_size(limit)
        )''', '''        super::say(
            "outbound_too_large",
            &[
                ("name", shown),
                ("size", &crate::attachment_context::human_readable_size(size)),
                ("limit", &crate::attachment_context::human_readable_size(limit)),
            ],
        )'''),
], [("inbound_disabled", "`{name}` was not downloaded: inbound attachments are disabled (`attachments.inbound false`)."),
    ("inbound_type_refused", "`{name}` was not downloaded: type `{type}` is not in `attachments.allowed_types`."),
    ("inbound_too_large", "`{name}` was not downloaded: {size} exceeds the {limit} inbound limit."),
    ("outbound_disabled", "`{name}` was not sent: outbound attachments are disabled (`attachments.outbound false`)."),
    ("outbound_too_large", "`{name}` was not sent: {size} exceeds the {limit} limit for documents Telegram bots can send. The file is still in the playground."),
], R)
apply('rust/src/telegram_bot/sandbox.rs', [
('''        SandboxJob::Snippet { language, .. } => format!(
            "cd {CONTAINER_WORKSPACE} && exec {} {CONTAINER_WORKSPACE}/{SNIPPET_DIR}/snippet.{}",
            language.interpreter(),
            language.extension()
        ),''', '''        // A shell line, not prose: assembled from parts.
        SandboxJob::Snippet { language, .. } => [
            "cd ",
            CONTAINER_WORKSPACE,
            " && exec ",
            language.interpreter(),
            " ",
            CONTAINER_WORKSPACE,
            "/",
            SNIPPET_DIR,
            "/snippet.",
            language.extension(),
        ]
        .concat(),'''),
('''            format!(
                "image `{}` is not in `sandbox.allowed_images`",
                settings.sandbox_image
            ),''', '''            super::say("image_not_allowed", &[("image", &settings.sandbox_image)]),'''),
('''            reason: format!("the Docker daemon is not reachable: {reason}"),''', '''            reason: super::say("docker_unreachable", &[("reason", &reason)]),'''),
('''            reason: format!(
                "the image `{}` could not be pulled: {reason}",
                settings.sandbox_image
            ),''', '''            reason: super::say(
                "image_pull_failed",
                &[("image", &settings.sandbox_image), ("reason", &reason)],
            ),'''),
('''            reason: format!("the snippet could not be written to the playground: {error}"),''', '''            reason: super::say("snippet_write_failed", &[("error", &error.to_string())]),'''),
], [("image_not_allowed", "image `{image}` is not in `sandbox.allowed_images`"),
    ("docker_unreachable", "the Docker daemon is not reachable: {reason}"),
    ("image_pull_failed", "the image `{image}` could not be pulled: {reason}"),
    ("snippet_write_failed", "the snippet could not be written to the playground: {error}"),
], R)
apply('rust/src/telegram_bot/settings.rs', [
('''                problems.push(format!("line {}: expected `key \\"value\\"`", index + 1));''',
 '''                let line = (index + 1).to_string();
                problems.push(super::say("settings_line_malformed", &[("line", &line)]));'''),
('''                problems.push(format!("line {}: unknown key `{key}`", index + 1));''',
 '''                let line = (index + 1).to_string();
                problems.push(super::say(
                    "settings_line_unknown_key",
                    &[("line", &line), ("key", &key)],
                ));'''),
('''                        self.problems.push(format!(
                            "`{key}` is pinned globally; the conversation value was ignored"
                        ));''', '''                        self.problems
                            .push(super::say("settings_pinned_ignored", &[("key", key)]));'''),
('''                            self.problems.push(format!(
                                "`{key}` may only be restricted in a conversation; the value was ignored"
                            ));''', '''                            self.problems
                                .push(super::say("settings_restrict_only", &[("key", key)]));'''),
('''        let invalid = || format!("`{key}`: invalid value `{value}`");''', '''        let invalid = || super::say("settings_invalid_value", &[("key", key), ("value", value)]);'''),
('''                        format!("`triggers`: invalid pattern `{pattern}`: {error}")''', '''                        super::say(
                            "settings_invalid_trigger",
                            &[("pattern", pattern), ("error", &error.to_string())],
                        )'''),
('''            _ => return Err(format!("unknown key `{key}`")),''', '''            _ => return Err(super::say("settings_unknown_key", &[("key", key)])),'''),
], [("settings_line_malformed", 'line {line}: expected `key "value"`'),
    ("settings_line_unknown_key", "line {line}: unknown key `{key}`"),
    ("settings_pinned_ignored", "`{key}` is pinned globally; the conversation value was ignored"),
    ("settings_restrict_only", "`{key}` may only be restricted in a conversation; the value was ignored"),
    ("settings_invalid_value", "`{key}`: invalid value `{value}`"),
    ("settings_invalid_trigger", "`triggers`: invalid pattern `{pattern}`: {error}"),
    ("settings_unknown_key", "unknown key `{key}`"),
], R)
