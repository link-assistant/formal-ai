# Issue #1700 — zsh cannot execute the installed Formal AI CLI

[Issue #1700](https://github.com/link-assistant/formal-ai/issues/1700) ·
[Pull request #1701](https://github.com/link-assistant/formal-ai/pull/1701)

## Timeline and source material

| UTC | Event | Evidence |
| --- | --- | --- |
| 2026-11-30, 14:46 | crates.io published 0.358.1. The GitHub release followed at 15:33 with standalone macOS, Linux and Windows CLI archives. | [Registry records](raw-data/crates-index-entries.json), [GitHub release metadata](raw-data/earlier-github-release.json) |
| 2026-11-30 | A separate client report exercised Formal AI 0.358.1 through Claude Code, Codex and OpenCode. The clients reached Formal AI and showed application-level behavior. The installation method and executable path were unrecorded. | [Issue #1668 case study](../issue-1668/README.md) |
| 2026-12-06, 18:30 | crates.io published 0.359.6. The Desktop Release run later skipped its producer because it found no matching published GitHub Release. The API still returned 404 during this investigation. | [Registry records](raw-data/crates-index-entries.json), [job results](raw-data/desktop-release-jobs.json), [resolver log](raw-data/desktop-release-resolver.log), [GitHub API response](raw-data/reported-github-release.json) |
| 2026-12-06, 21:24 | The reporter reran `cargo install formal-ai`. Cargo reported 0.359.6 already installed. zsh denied all three `formal-ai with …` launches. After authentication, `sudo formal-ai with codex` returned `command not found`. The reporter recalled previous successful launches. | [Issue payload](raw-data/issue.json), [original screenshot](raw-data/reporter-screenshot.png) |
| 2026-12-06 | Cargo 1.100.0 and zsh 5.9 reproduced the skip and all three denials using an isolated, tracked executable without execute permissions. Restoring the bit let each invocation enter the fixture. The reproduced Cargo behavior was reported upstream. | [Replay log](raw-data/cargo-zsh-replay.log), [Cargo issue #17870](https://github.com/rust-lang/cargo/issues/17870) |

The GitHub issue had [no comments](raw-data/comments.json) or
[sub-issues](raw-data/sub-issues.json) at collection. The screenshot and its
transcript are the available reporter evidence. The screenshot's SHA-256 is
`5f635842558391bed671377171c58bde165504991ff17e9741d604c1dbfdbcd5`. The
checkout and PR identifier shown in the prompt describe an unrelated Pages
worktree. They do not identify the file zsh selected. [PR #1547](https://github.com/link-assistant/formal-ai/pull/1547)

## Root causes and evidence limits

### Cargo and zsh

Cargo's freshness check uses installation-ledger metadata and whether the
tracked destination exists. Its duplicate check does not verify that a file
is executable. In the isolated replay Cargo saw the correct package version
and both binary names, returned success without compiling, and left the
non-executable file unchanged. zsh then returned 126 for each invocation.
Restoring only execute permission changed each result from a shell error to a
fixture launch. The registry release was resolved by real Cargo and the two
installed entries were controlled fixture scripts. No agent client was started.
[Cargo 1.100 install tracker](https://github.com/rust-lang/cargo/blob/3acc79c0c/src/ops/common_for_install_and_uninstall.rs#L166-L270) ·
[zsh 5.9 command execution](https://github.com/zsh-users/zsh/blob/zsh-5.9/Src/exec.c#L745-L829)

The reporter's error occurs during shell or OS execution, before Formal AI can
read the chosen client argument or write an application log. The screenshot
does not identify the selected path, file type, mode, owner, ACL or mount
flags. A lost execute bit is a confirmed cause for the reproduced sequence.
An inaccessible parent directory, a directory or stale shim at the selected
name, a different Cargo install root, or an OS execution restriction can also
require separate confirmation. The installation diagnostics now collect
command resolution and executable behavior outside the binary.
[POSIX exec error conditions](https://pubs.opengroup.org/onlinepubs/9799919799/functions/exec.html)

`sudo` performed a different command lookup and found no command in its
effective search path. A user-local Cargo bin directory can be absent there.
The report gives neither the effective `sudo` policy nor its search path.
[The sudoers manual's secure_path setting](https://www.sudo.ws/docs/man/sudoers.man/#secure_path)

### Formal AI installer and release checks

A comparison of `v0.358.1` and `v0.359.6` found no changes in
`scripts/install.sh`, `scripts/install.ps1`,
`scripts/smoke-test-published-crate.sh`, or the standalone wrapper source.
There are Rust entry-point changes between the tags, downstream of the shell
launch. The version history has no confirmed first bad tag for executable
permissions. The absence of a 0.359.6 GitHub Release limits use of its prebuilt
package. It does not account for the denial after a crates.io Cargo install.
The broader publication issue is tracked separately. [Issue #1203](https://github.com/link-assistant/formal-ai/issues/1203)

The project-controlled failure was reproduced in both universal installers.
Their Cargo fallback treated a zero exit as proof that the CLI could launch.
With the old scripts, a healthy binary elsewhere on `PATH` could also hide
a damaged file in a known Cargo install root. The published-crate smoke
already launched the primary binary by full path, but explicitly selected
only one Cargo target and skipped testing which command the shell resolved.

## Requirements, solutions and verification

| Requirement | Solution and verification |
| --- | --- |
| Preserve the issue's logs and data and reconstruct the sequence | Retain the issue, comment and sub-issue responses, original screenshot, named release and Cargo records, controlled replay logs, and upstream issue payload under [raw-data](raw-data/). |
| Investigate the regression across all three clients | Reproduce all three denials and recover all three in one bounded scratch install. Use the same binary-level check because client selection happens after the shell launch. The previous working release documents client reachability. [Replay experiment](../../../experiments/issue-1700/reproduce.sh) |
| Fix the project-controlled failure across installer entry points | Unix shell and PowerShell check the Cargo fallback executable before reporting success. An explicit `CARGO_INSTALL_ROOT` takes precedence over a different executable on `PATH`. If Cargo succeeded but the CLI cannot start, the installer gives the path and repair guidance. The `cli` and `telegram` entry points use the same check. `all` keeps its best-effort behavior. |
| Add opt-in diagnosis where the reporter's data is insufficient | The `doctor` target checks the candidate file and the command selected on `PATH`. It exits with an error on a failed check and performs no install or release lookup. The [troubleshooting guide](../../configuration/cli-installation.md) includes calling-shell resolution, custom Cargo roots, ACL checks, and user-owned repair. |
| Research possible solutions and existing tools | Cargo's [`--force` and install-root options](https://doc.rust-lang.org/cargo/commands/cargo-install.html) already replace damaged binaries and select the intended prefix. `chmod u+x` repairs a known good file with only an owner execute bit missing. zsh's [command and hash builtins](https://zsh.sourceforge.io/Doc/Release/Shell-Builtin-Commands.html) support lookup and rehashing. [cargo-binstall](https://github.com/cargo-bins/cargo-binstall) is an alternative delivery path when a matching release asset exists. The universal installer already uses the project's prebuilt archives and Cargo fallback, so the launch check needs no new dependency. |
| Report the upstream behavior with reproduction, workaround and code suggestion | File the verified Cargo ledger case with a standalone scratch-directory reproduction, targeted repair commands, and a suggestion to mark an unusable tracked executable dirty on Unix. Inspecting the file should preserve Cargo's conflict checks for unrelated executables. [Cargo issue #17870](https://github.com/rust-lang/cargo/issues/17870), [captured issue](raw-data/cargo-upstream-issue.json) |
| Prevent the false success from recurring | Use the existing offline archive installer suite for Unix and PowerShell. Extend the published-crate smoke to install both Cargo binaries as users do, confirm their selection on `PATH` and launch both. The prebuilt archive continues to exercise its advertised `formal-ai` binary. [Before](raw-data/regression-before.log), [after](raw-data/regression-after.log) |

Run the real Cargo/zsh fixture with `bash experiments/issue-1700/reproduce.sh`.
It pins the crate version so later releases do not change the result and guards
against accidental compilation. Run the offline regression with
`node --test --test-concurrency=1 rust/tests/web/issue-1181-cli-release-assets.test.mjs`.
The original scripts fail all four issue-specific cases. The new scripts pass
the issue-specific cases and the existing archive controls. PowerShell 7.7 was
used for the PowerShell tests with a simulated CLI on Linux. A subsequent
release run exercises the actual published crate through the smoke script.

## Formal AI session evidence

The JavaScript Formal AI driver read the
[existing release smoke script](raw-data/formal-ai-install-smoke-read.log)
and [the replay](raw-data/formal-ai-replay-read.log). A request to judge the
reporter's actual file mode from the fixture [failed to parse](raw-data/formal-ai-replay-reasoning.log).
The second replay request returned the transcript without the requested
interpretation. These sessions record inspection and a reasoning gap. The
implementation and independent conclusions were authored externally with
zero Formal AI authorship credit.
