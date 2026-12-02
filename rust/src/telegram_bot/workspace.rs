//! Per-conversation folders, playground reset and retention (issue #1677 §3, §11).
//!
//! Layout under `<state_dir>/conversations/<scope>/`:
//!
//! * `settings.lino` — the conversation's scoped settings;
//! * `activity` — the Unix time of the last processed message;
//! * `idle-reset` — the Unix time of the last idle reset;
//! * `workspace/` — the playground, the **only** folder bind-mounted into the
//!   per-command container (at `/workspace`). Scoped settings and activity
//!   stamps live beside it, out of the container's reach.
//!
//! Idle reset (on by default, `workspace.idle_reset_minutes`) removes the
//! conversation's execution containers but keeps `workspace/`, so a later
//! turn resumes in the same folder. `/reset` empties the folder explicitly,
//! and retention (`workspace.retention_days`, 7 by default) deletes the whole
//! conversation folder.
//!
//! `<scope>` is a SHA-256 pseudonym of the chat id, so folder names never
//! reveal Telegram ids.

use std::collections::BTreeMap;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use sha2::{Digest, Sha256};

/// Folder inside the playground for snippets the bot writes before running them.
pub const SNIPPET_FOLDER: &str = ".formal-ai";
/// Folder inside the playground for downloaded attachments.
pub const INBOX_FOLDER: &str = "inbox";
/// Cap on files inspected by a snapshot, so a runaway program cannot make the
/// bot walk millions of entries.
const SNAPSHOT_LIMIT: usize = 5_000;
static STAGED_FILE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// Current Unix time in seconds.
#[must_use]
pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

/// Stable pseudonym for a conversation scope.
#[must_use]
pub fn scope_identifier(chat_id: i64) -> String {
    scoped_identifier("formal-ai-telegram-chat", chat_id)
}

/// Guest chat IDs may overlap with membership chat IDs.
#[must_use]
pub fn guest_scope_identifier(chat_id: i64) -> String {
    scoped_identifier("formal-ai-telegram-guest", chat_id)
}

fn scoped_identifier(namespace: &str, chat_id: i64) -> String {
    let digest = Sha256::digest(format!("{namespace}:{chat_id}").as_bytes());
    digest
        .iter()
        .take(12)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// One conversation's folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conversation {
    pub scope: String,
    pub root: PathBuf,
    pub workspace: PathBuf,
}

/// File metadata used to find files a run created or changed.
pub type Snapshot = BTreeMap<String, (u64, u128)>;

impl Conversation {
    /// Conversation folder for `chat_id` (created on demand).
    ///
    /// # Errors
    /// Returns the I/O error when the folders cannot be created.
    pub fn open(state_dir: &Path, chat_id: i64) -> std::io::Result<Self> {
        Self::open_scope(state_dir, scope_identifier(chat_id))
    }

    pub(super) fn open_scope(state_dir: &Path, scope: String) -> io::Result<Self> {
        let root = conversations_directory(state_dir).join(&scope);
        let workspace = root.join("workspace");
        std::fs::create_dir_all(&workspace)?;
        Ok(Self {
            scope,
            root,
            workspace,
        })
    }

    /// Conversation at an existing folder (maintenance sweeps).
    #[must_use]
    pub fn at(root: &Path) -> Self {
        Self {
            scope: root
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            root: root.to_path_buf(),
            workspace: root.join("workspace"),
        }
    }

    #[must_use]
    pub fn settings_file(&self) -> PathBuf {
        self.root.join("settings.lino")
    }

    fn activity_file(&self) -> PathBuf {
        self.root.join("activity")
    }

    /// Last recorded activity.
    #[must_use]
    pub fn last_activity(&self) -> Option<u64> {
        read_activity(&self.root)
    }

    /// A configured retention period includes folders created by a settings
    /// command or an interrupted turn, before the first activity stamp.
    #[must_use]
    pub fn retention_due(&self, now: u64, days: u64) -> bool {
        days != 0
            && self
                .last_activity()
                .or_else(|| {
                    std::fs::metadata(&self.root)
                        .ok()?
                        .modified()
                        .ok()?
                        .duration_since(UNIX_EPOCH)
                        .ok()
                        .map(|elapsed| elapsed.as_secs())
                })
                .is_some_and(|last| now.saturating_sub(last) >= days.saturating_mul(86_400))
    }

    /// Record activity at `now`.
    pub fn touch(&self, now: u64) {
        if let Err(error) = std::fs::write(self.activity_file(), now.to_string()) {
            crate::diagnostic!("error"; "telegram-bot: cannot record activity: {error}");
        }
    }

    /// Whether the playground has been idle long enough to be reset.
    #[must_use]
    pub fn idle_reset_due(&self, now: u64, idle_minutes: u64) -> bool {
        self.last_activity()
            .is_some_and(|last| now.saturating_sub(last) >= idle_minutes.saturating_mul(60))
    }

    /// Whether an idle reset is due and has not happened since the last
    /// activity.
    #[must_use]
    pub fn idle_reset_pending(&self, now: u64, idle_minutes: u64) -> bool {
        self.idle_reset_due(now, idle_minutes)
            && match (self.last_idle_reset(), self.last_activity()) {
                (Some(reset), Some(activity)) => reset < activity,
                _ => true,
            }
    }

    /// Unix time of the last idle reset.
    #[must_use]
    pub fn last_idle_reset(&self) -> Option<u64> {
        std::fs::read_to_string(self.root.join("idle-reset"))
            .ok()
            .and_then(|text| text.trim().parse().ok())
    }

    /// Record an idle reset at `now`.
    pub fn mark_idle_reset(&self, now: u64) {
        if let Err(error) = std::fs::write(self.root.join("idle-reset"), now.to_string()) {
            crate::diagnostic!("error"; "telegram-bot: cannot record idle reset: {error}");
        }
    }

    /// Empty the playground, keeping the conversation's settings.
    ///
    /// # Errors
    /// Returns the I/O error when the folder cannot be recreated.
    pub fn reset_workspace(&self) -> std::io::Result<()> {
        if self.workspace.exists() {
            std::fs::remove_dir_all(&self.workspace)?;
        }
        std::fs::create_dir_all(&self.workspace)
    }

    /// Delete the whole conversation folder (`/forget`).
    ///
    /// # Errors
    /// Returns the I/O error when the folder cannot be removed.
    pub fn forget(&self) -> std::io::Result<()> {
        if self.root.exists() {
            std::fs::remove_dir_all(&self.root)?;
        }
        Ok(())
    }

    /// Relative paths, sizes and modification times of playground files.
    #[must_use]
    pub fn snapshot(&self) -> Snapshot {
        let mut files = Snapshot::new();
        walk(&self.workspace, &self.workspace, &mut files);
        files
    }

    /// Files a run created or changed between two snapshots (snippets excluded).
    #[must_use]
    pub fn changed_files(before: &Snapshot, after: &Snapshot) -> Vec<String> {
        after
            .iter()
            .filter(|(path, meta)| {
                !path.starts_with(&format!("{SNIPPET_FOLDER}/")) && before.get(*path) != Some(*meta)
            })
            .map(|(path, _)| path.clone())
            .collect()
    }

    /// Stage a bot-written file outside the mounted directory, then replace
    /// the destination within the playground without following a symlink.
    ///
    /// # Errors
    /// Returns an error for an invalid path, failed write or failed install.
    pub fn store_file<T>(
        &self,
        relative: &Path,
        write: impl FnOnce(&Path) -> io::Result<T>,
    ) -> io::Result<T> {
        let parts: Vec<_> = relative
            .components()
            .map(|component| match component {
                Component::Normal(name) => Ok(name),
                _ => Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "workspace_path",
                )),
            })
            .collect::<io::Result<_>>()?;
        let (name, parents) = parts
            .split_last()
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "workspace_path"))?;
        self.with_staged_file(|staged| {
            let value = write(staged)?;
            install_file(&self.workspace, parents, name, staged)?;
            Ok(value)
        })
    }

    pub(super) fn with_staged_file<T>(
        &self,
        use_file: impl FnOnce(&Path) -> io::Result<T>,
    ) -> io::Result<T> {
        let sequence = STAGED_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let staging = self
            .root
            .join(format!(".stage-{}-{sequence}", std::process::id()));
        std::fs::create_dir(&staging)?;
        let result = use_file(&staging.join("file"));
        let _ = std::fs::remove_dir_all(staging);
        result
    }

    /// Open a previously resolved file within the workspace.
    pub(super) fn open_resolved_file(&self, path: &Path) -> io::Result<std::fs::File> {
        let root = self.workspace.canonicalize()?;
        let relative = path.strip_prefix(root).map_err(io::Error::other)?;
        let parts: Vec<_> = relative.iter().collect();
        let (name, parents) = parts.split_last().ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidInput, "expected a workspace file")
        })?;
        open_file(&self.workspace, parents, name)
    }

    /// Write generated content into the playground.
    ///
    /// # Errors
    /// Returns the underlying staging or installation error.
    pub fn write_file(&self, relative: &Path, contents: &str) -> io::Result<()> {
        self.store_file(relative, |staged| std::fs::write(staged, contents))
    }

    /// Resolve a user-supplied relative path inside the playground, refusing
    /// absolute paths, `..` and symlinks that lead outside.
    #[must_use]
    pub fn resolve(&self, relative: &str) -> Option<PathBuf> {
        let relative = relative.trim().trim_start_matches("/workspace/");
        let candidate = Path::new(relative);
        if relative.is_empty()
            || candidate.is_absolute()
            || candidate
                .components()
                .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
        {
            return None;
        }
        let joined = self.workspace.join(candidate);
        let canonical = joined.canonicalize().ok()?;
        let root = self.workspace.canonicalize().ok()?;
        (canonical.starts_with(&root) && canonical.is_file()).then_some(canonical)
    }
}

#[cfg(unix)]
fn open_file(
    workspace: &Path,
    parents: &[&std::ffi::OsStr],
    name: &std::ffi::OsStr,
) -> io::Result<std::fs::File> {
    use rustix::fs::{Mode, OFlags, open, openat};

    let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let mut directory = open(workspace, flags, Mode::empty())?;
    for &parent in parents {
        directory = openat(&directory, parent, flags, Mode::empty())?;
    }
    let file_flags = OFlags::RDONLY | OFlags::NONBLOCK | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let file = std::fs::File::from(openat(&directory, name, file_flags, Mode::empty())?);
    if !file.metadata()?.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected a workspace file",
        ));
    }
    Ok(file)
}

#[cfg(not(unix))]
fn open_file(
    workspace: &Path,
    parents: &[&std::ffi::OsStr],
    name: &std::ffi::OsStr,
) -> io::Result<std::fs::File> {
    let path = parents
        .iter()
        .fold(workspace.to_path_buf(), |path, parent| path.join(parent))
        .join(name);
    let canonical = path.canonicalize()?;
    if canonical.starts_with(workspace.canonicalize()?) && canonical.is_file() {
        return std::fs::File::open(canonical);
    }
    Err(io::Error::new(
        io::ErrorKind::InvalidInput,
        "expected a workspace file",
    ))
}

#[cfg(unix)]
fn install_file(
    workspace: &Path,
    parents: &[&std::ffi::OsStr],
    name: &std::ffi::OsStr,
    staged: &Path,
) -> io::Result<()> {
    use rustix::fs::{CWD, Mode, OFlags, mkdirat, open, openat, renameat};

    let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let mut directory = open(workspace, flags, Mode::empty())?;
    for &parent in parents {
        match mkdirat(&directory, parent, Mode::from_bits_truncate(0o777)) {
            Ok(()) | Err(rustix::io::Errno::EXIST) => {}
            Err(error) => return Err(error.into()),
        }
        directory = openat(&directory, parent, flags, Mode::empty())?;
    }
    renameat(CWD, staged, &directory, name)?;
    Ok(())
}

#[cfg(not(unix))]
fn install_file(
    workspace: &Path,
    parents: &[&std::ffi::OsStr],
    name: &std::ffi::OsStr,
    staged: &Path,
) -> io::Result<()> {
    let mut directory = workspace.to_path_buf();
    for &parent in parents {
        directory.push(parent);
        match std::fs::create_dir(&directory) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
        if !std::fs::symlink_metadata(&directory)?.file_type().is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "workspace_path",
            ));
        }
    }
    std::fs::rename(staged, directory.join(name))
}

fn walk(root: &Path, dir: &Path, files: &mut Snapshot) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if files.len() >= SNAPSHOT_LIMIT {
            return;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            walk(root, &path, files);
        } else if kind.is_file()
            && let Ok(meta) = entry.metadata()
            && let Ok(relative) = path.strip_prefix(root)
        {
            let modified = meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |elapsed| elapsed.as_nanos());
            files.insert(
                relative.to_string_lossy().replace('\\', "/"),
                (meta.len(), modified),
            );
        }
    }
}

/// `<state_dir>/conversations`.
#[must_use]
pub fn conversations_directory(state_dir: &Path) -> PathBuf {
    state_dir.join("conversations")
}

fn read_activity(root: &Path) -> Option<u64> {
    std::fs::read_to_string(root.join("activity"))
        .ok()
        .and_then(|text| text.trim().parse().ok())
}

/// Delete expired conversation folders using a uniform retention period.
#[must_use]
pub fn cleanup_expired(state_dir: &Path, retention_days: u64, now: u64) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(conversations_directory(state_dir)) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| Conversation::at(&entry.path()))
        .filter(|conversation| {
            conversation.retention_due(now, retention_days) && conversation.forget().is_ok()
        })
        .map(|conversation| conversation.scope)
        .collect()
}
