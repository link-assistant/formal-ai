//! Per-command ephemeral containers over the conversation playground
//! (issue #1677 §2, §3).
//!
//! Every run is a fresh `docker run --rm` (or link-foundation/start
//! `$ --isolated docker`) container from an allowlisted image, with no
//! network by default, memory/CPU/process limits, dropped capabilities and
//! exactly one bind mount: the conversation's playground at `/workspace`.
//! Nothing else from the bot's file system is visible, so files persist
//! between commands of one conversation and never leak to another.

#[cfg(unix)]
use std::os::unix::fs::DirBuilderExt;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use super::settings::{BotSettings, SandboxRunner};
use super::workspace::{Conversation, SNIPPET_FOLDER};

/// Container path of the playground mount.
pub const CONTAINER_WORKSPACE: &str = "/workspace";
/// Label carried by every sandbox container (value: the scope pseudonym).
pub const SCOPE_LABEL: &str = "formal-ai.telegram.scope";
/// Output kept from one run (stdout and stderr each).
const OUTPUT_LIMIT: usize = 64 * 1024;

/// Languages the sandbox runs directly.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SnippetLanguage {
    Python,
    JavaScript,
    Shell,
}

impl SnippetLanguage {
    /// Map a fence tag; an empty tag means Python (the seed default).
    #[must_use]
    pub fn from_tag(tag: &str) -> Option<Self> {
        match tag.trim().to_ascii_lowercase().as_str() {
            "" | "python" | "py" | "python3" => Some(Self::Python),
            "js" | "javascript" | "node" | "mjs" => Some(Self::JavaScript),
            "sh" | "bash" | "shell" | "console" | "zsh" => Some(Self::Shell),
            _ => None,
        }
    }

    #[must_use]
    pub const fn extension(self) -> &'static str {
        match self {
            Self::Python => "py",
            Self::JavaScript => "js",
            Self::Shell => "sh",
        }
    }

    #[must_use]
    pub const fn interpreter(self) -> &'static str {
        match self {
            Self::Python => "python3",
            Self::JavaScript => "node",
            Self::Shell => "bash",
        }
    }
}

/// What to run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SandboxJob {
    /// A source snippet written to `/workspace/.formal-ai/snippet.<ext>`.
    Snippet {
        language: SnippetLanguage,
        code: String,
    },
    /// A shell command line run from `/workspace`.
    Command(String),
}

/// A planned container invocation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SandboxInvocation {
    pub program: String,
    pub arguments: Vec<String>,
    pub container_name: String,
    /// Human-readable backend name, e.g. `docker:konard/box-python:2.10.2`.
    pub backend: String,
}

/// Result of one run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SandboxOutcome {
    /// Nothing ran. `backend` names the backend that refused.
    Refused { backend: String, reason: String },
    /// The container ran (successfully or not).
    Finished {
        backend: String,
        command: String,
        exit_code: Option<i32>,
        timed_out: bool,
        output: String,
        elapsed: Duration,
        deadline: Duration,
        changed_files: Vec<String>,
    },
}

/// Backend label for messages.
#[must_use]
pub fn backend_label(settings: &BotSettings) -> String {
    match settings.sandbox_runner {
        SandboxRunner::Docker => format!("docker:{}", settings.sandbox_image),
        SandboxRunner::Start => format!("start:{}", settings.sandbox_image),
        SandboxRunner::Disabled => String::from("disabled"),
    }
}

/// Deterministic container name for one run.
#[must_use]
pub fn container_name(scope: &str, run_identifier: u64) -> String {
    format!("formal-ai-tg-{scope}-{run_identifier:x}")
}

fn shell_line(job: &SandboxJob) -> String {
    match job {
        // A shell line, not prose: assembled from parts.
        SandboxJob::Snippet { language, .. } => [
            "cd ",
            CONTAINER_WORKSPACE,
            " && exec ",
            language.interpreter(),
            " ",
            CONTAINER_WORKSPACE,
            "/",
            SNIPPET_FOLDER,
            "/snippet.",
            language.extension(),
        ]
        .concat(),
        SandboxJob::Command(command) => format!("cd {CONTAINER_WORKSPACE} && {command}"),
    }
}

/// Build the container invocation, or refuse with a reason.
///
/// # Errors
/// Returns `(backend, reason)` when settings forbid the run.
pub fn plan(
    settings: &BotSettings,
    conversation: &Conversation,
    job: &SandboxJob,
    run_identifier: u64,
) -> Result<SandboxInvocation, (String, String)> {
    let backend = backend_label(settings);
    if !settings.execution_enabled {
        return Err((
            backend,
            String::from("code execution is disabled (`execution.enabled false`)"),
        ));
    }
    if settings.sandbox_runner == SandboxRunner::Disabled {
        return Err((
            backend,
            String::from("the sandbox runner is disabled (`sandbox.runner disabled`)"),
        ));
    }
    if !settings.image_allowed(&settings.sandbox_image)
        || !settings
            .sandbox_image
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._:/@-".contains(&byte))
        || settings.sandbox_image.starts_with('-')
    {
        return Err((
            backend,
            super::say("image_not_allowed", &[("image", &settings.sandbox_image)]),
        ));
    }
    let workspace = conversation.workspace.display().to_string();
    if workspace.contains(':') || workspace.contains(',') {
        return Err((
            backend,
            String::from("the playground path cannot be mounted safely"),
        ));
    }
    let name = container_name(&conversation.scope, run_identifier);
    let mount = format!("{workspace}:{CONTAINER_WORKSPACE}");
    let label = format!("{SCOPE_LABEL}={}", conversation.scope);
    let network = if settings.sandbox_network_enabled {
        "bridge"
    } else {
        "none"
    };
    let line = shell_line(job);
    let (program, mut arguments): (_, Vec<String>) = match settings.sandbox_runner {
        SandboxRunner::Docker => {
            let arguments = [
                "run",
                "--rm",
                "--name",
                &name,
                "--workdir",
                CONTAINER_WORKSPACE,
            ]
            .map(str::to_owned)
            .to_vec();
            (settings.sandbox_docker.clone(), arguments)
        }
        SandboxRunner::Start => {
            // An explicit shell skips Start's extra Docker runs to discover one.
            let arguments = [
                "--isolated",
                "docker",
                "--attached",
                "--shell",
                "bash",
                "--session",
                &name,
                "--auto-remove-docker-container",
                "--image",
                &settings.sandbox_image,
            ]
            .map(str::to_owned)
            .to_vec();
            (settings.sandbox_start.clone(), arguments)
        }
        SandboxRunner::Disabled => unreachable!("handled above"),
    };
    arguments.extend(
        [
            "--init",
            "--label",
            &label,
            "--network",
            network,
            "--security-opt",
            "no-new-privileges",
            "--cap-drop",
            "ALL",
            "--volume",
            &mount,
        ]
        .map(str::to_owned),
    );
    if !settings.sandbox_memory.is_empty() {
        arguments.extend(
            [
                "--memory",
                &settings.sandbox_memory,
                "--memory-swap",
                &settings.sandbox_memory,
            ]
            .map(str::to_owned),
        );
    }
    if !settings.sandbox_cpus.is_empty() {
        arguments.extend(["--cpus", &settings.sandbox_cpus].map(str::to_owned));
    }
    if settings.sandbox_pids > 0 {
        arguments.extend([
            String::from("--pids-limit"),
            settings.sandbox_pids.to_string(),
        ]);
    }
    if settings.sandbox_runner == SandboxRunner::Start {
        arguments.push(String::from("--"));
    } else {
        arguments.push(settings.sandbox_image.clone());
    }
    arguments.extend(["bash", "-l", "-c", &line].map(str::to_owned));
    Ok(SandboxInvocation {
        program,
        arguments,
        container_name: name,
        backend,
    })
}

fn probe(program: &str, arguments: &[&str], timeout: Duration) -> Result<(), String> {
    let mut command = Command::new(program);
    command.args(arguments);
    match crate::bounded_process::command_output(command, timeout, 16 * 1024, 16 * 1024) {
        Ok(output) if output.status.success() => Ok(()),
        Ok(output) => Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()),
        Err(error) => Err(error.to_string()),
    }
}

/// Run one job in a fresh container.
#[must_use]
pub fn run(
    settings: &BotSettings,
    conversation: &Conversation,
    job: &SandboxJob,
) -> SandboxOutcome {
    let run_identifier = u64::try_from(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos())
            & u128::from(u64::MAX),
    )
    .unwrap_or_default();
    let invocation = match plan(settings, conversation, job, run_identifier) {
        Ok(invocation) => invocation,
        Err((backend, reason)) => return SandboxOutcome::Refused { backend, reason },
    };
    let docker = settings.sandbox_docker.as_str();
    if let Err(reason) = probe(
        docker,
        &["info", "--format", "{{.ServerVersion}}"],
        Duration::from_secs(15),
    ) {
        return SandboxOutcome::Refused {
            backend: invocation.backend,
            reason: super::say("docker_unreachable", &[("reason", &reason)]),
        };
    }
    if probe(
        docker,
        &["image", "inspect", &settings.sandbox_image],
        Duration::from_secs(15),
    )
    .is_err()
        && let Err(reason) = probe(
            docker,
            &["pull", &settings.sandbox_image],
            Duration::from_secs(settings.sandbox_pull_timeout_seconds),
        )
    {
        return SandboxOutcome::Refused {
            backend: invocation.backend,
            reason: super::say(
                "image_pull_failed",
                &[("image", &settings.sandbox_image), ("reason", &reason)],
            ),
        };
    }
    if let SandboxJob::Snippet { language, code } = job
        && let Err(error) = write_snippet(conversation, *language, code)
    {
        return SandboxOutcome::Refused {
            backend: invocation.backend,
            reason: super::say("snippet_write_failed", &[("error", &error.to_string())]),
        };
    }
    let before = conversation.snapshot();
    let deadline = Duration::from_secs(settings.sandbox_timeout_seconds);
    let mut command = Command::new(&invocation.program);
    command.args(&invocation.arguments);
    let start_logs = if settings.sandbox_runner == SandboxRunner::Start {
        let directory = conversation.root.join(&invocation.container_name);
        let builder = std::fs::DirBuilder::new();
        #[cfg(unix)]
        let builder = {
            let mut builder = builder;
            builder.mode(0o700);
            builder
        };
        if let Err(error) = builder.create(&directory) {
            return SandboxOutcome::Refused {
                backend: invocation.backend,
                reason: error.to_string(),
            };
        }
        command
            .env("START_DOCKER_BIN", docker)
            .env("START_TEMP_ROOT", &directory)
            .env("START_LOG_DIR", directory.join("logs"))
            .env("START_DISABLE_TRACKING", "true")
            .env("START_DISABLE_AUTO_ISSUE", "true")
            .env("START_DISABLE_LOG_UPLOAD", "true")
            .env("START_DISABLE_SUBSTITUTIONS", "true");
        Some(directory)
    } else {
        None
    };
    let started = Instant::now();
    let (exit_code, timed_out, stdout, stderr) =
        match crate::bounded_process::command_output(command, deadline, OUTPUT_LIMIT, OUTPUT_LIMIT)
        {
            Ok(output) => (output.status.code(), false, output.stdout, output.stderr),
            Err(failure) => {
                let timed_out = failure.timed_out();
                let exit = failure.observed_status().and_then(|status| status.code());
                let mut stderr = failure.partial_stderr().to_vec();
                if !timed_out {
                    stderr.extend_from_slice(format!("\n{failure}").as_bytes());
                }
                (exit, timed_out, failure.partial_stdout().to_vec(), stderr)
            }
        };
    let elapsed = started.elapsed();
    // A client killed at the deadline does not stop the container; remove it.
    let _ = probe(
        docker,
        &["rm", "--force", &invocation.container_name],
        Duration::from_secs(30),
    );
    if let Some(directory) = start_logs {
        let _ = std::fs::remove_dir_all(directory);
    }
    let after = conversation.snapshot();
    let mut output = String::from_utf8_lossy(&stdout).into_owned();
    let stderr = String::from_utf8_lossy(&stderr);
    if !stderr.trim().is_empty() {
        if !output.is_empty() && !output.ends_with('\n') {
            output.push('\n');
        }
        output.push_str(&stderr);
    }
    SandboxOutcome::Finished {
        backend: invocation.backend,
        command: std::iter::once(invocation.program.as_str())
            .chain(invocation.arguments.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join(" "),
        exit_code,
        timed_out,
        output,
        elapsed,
        deadline,
        changed_files: Conversation::changed_files(&before, &after),
    }
}

fn write_snippet(
    conversation: &Conversation,
    language: SnippetLanguage,
    code: &str,
) -> std::io::Result<()> {
    let path = Path::new(SNIPPET_FOLDER).join(format!("snippet.{}", language.extension()));
    conversation.write_file(&path, code)
}

/// Remove lingering containers of one conversation (idle reset, `/reset`).
///
/// # Errors
/// Returns the Docker command error when cleanup cannot be confirmed.
pub fn remove_scope_containers(settings: &BotSettings, scope: &str) -> Result<(), String> {
    if settings.sandbox_runner == SandboxRunner::Disabled {
        return Ok(());
    }
    let mut command = Command::new(&settings.sandbox_docker);
    command.args([
        "ps",
        "--all",
        "--quiet",
        "--filter",
        &format!("label={SCOPE_LABEL}={scope}"),
    ]);
    let output = crate::bounded_process::command_output(
        command,
        Duration::from_secs(15),
        64 * 1024,
        16 * 1024,
    )
    .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    let output = String::from_utf8_lossy(&output.stdout);
    let mut containers = output.split_whitespace().peekable();
    if containers.peek().is_none() {
        return Ok(());
    }
    let arguments: Vec<_> = ["rm", "--force"].into_iter().chain(containers).collect();
    probe(
        &settings.sandbox_docker,
        &arguments,
        Duration::from_secs(60),
    )
}

/// Extract the job from `/run` arguments: a fenced block (language from the
/// fence tag) or a shell command line.
///
/// # Errors
/// Returns the unsupported fence tag.
pub fn job_from_run_arguments(arguments: &str) -> Result<Option<SandboxJob>, String> {
    let arguments = arguments.trim();
    if arguments.is_empty() {
        return Ok(None);
    }
    if let Some((tag, code)) = first_fence(arguments) {
        let language = SnippetLanguage::from_tag(&tag).ok_or(tag)?;
        return Ok(Some(SandboxJob::Snippet { language, code }));
    }
    let inline = arguments
        .strip_prefix('`')
        .and_then(|rest| rest.strip_suffix('`'))
        .unwrap_or(arguments);
    Ok(Some(SandboxJob::Command(inline.to_owned())))
}

/// The first fenced code block: `(tag, code)`.
#[must_use]
pub fn first_fence(text: &str) -> Option<(String, String)> {
    let open = text.find("```")?;
    let after = &text[open + 3..];
    let newline = after.find('\n')?;
    let tag = after[..newline].trim().to_owned();
    let body = &after[newline + 1..];
    let close = body.find("```")?;
    let code = body[..close].trim_end().to_owned();
    (!code.trim().is_empty()).then_some((tag, code))
}
