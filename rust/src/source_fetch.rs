//! Cached, content-addressed retrieval for external evidence.
//!
//! Live access is opt-in. Every successful result owns the retrieved bytes and
//! provenance calculated from those bytes; callers never construct `source:`
//! or `cache_hit:` events from a request alone.

use std::cell::Cell;
use std::error::Error;
use std::fmt::{Display, Formatter, Write as _};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use sha2::{Digest, Sha256};

mod cache_budget;
#[cfg(not(target_arch = "wasm32"))]
mod public_page;
mod seed_captures;
mod transport;
pub(crate) use transport::bounded_output_with_input;

#[cfg(not(target_arch = "wasm32"))]
pub(crate) use public_page::{PublicPageTransport, search_page_url};

use crate::event_log::EventLog;
use crate::translation::cache::cache_key;

const CACHE_FORMAT_VERSION: &str = "source-capture-v2";
const LEGACY_CACHE_FORMAT_VERSION: &str = "source-capture-v1";
const DEFAULT_TTL_SECONDS: u64 = 60 * 60 * 24 * 60;
static TEMP_FILE_ID: AtomicU64 = AtomicU64::new(0);
const USER_AGENT: &str = concat!(
    "formal-ai/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/link-assistant/formal-ai; source retrieval)"
);

thread_local! {
    // Native protocol solving is synchronous on the request thread. Using a
    // counter lets nested observers share the same transport observation.
    static NETWORK_RETRIEVALS: Cell<u64> = const { Cell::new(0) };
}

pub(crate) fn network_retrieval_count() -> u64 {
    NETWORK_RETRIEVALS.get()
}

pub(crate) fn note_network_retrieval() {
    NETWORK_RETRIEVALS.set(network_retrieval_count().wrapping_add(1));
}

/// A transport capable of returning the exact response bytes.
pub trait SourceTransport: Send + Sync {
    fn get(&self, url: &str) -> Result<Vec<u8>, FetchError>;
}

/// Marker curl writes the observed HTTP status behind, on stderr.
///
/// `%{stderr}` redirects the rest of the `--write-out` template away from the
/// body, so a status can be read without touching the captured bytes. A curl
/// too old to understand it simply writes the template literally, the marker
/// does not parse, and the failure stays a plain transport error — the reader
/// below never guesses a status it did not see.
const STATUS_TEMPLATE: &str = "%{stderr}formal_ai_http_status=%{http_code}\n";

/// The status curl reported, when it reported one.
fn http_status(stderr: &str) -> Option<u16> {
    stderr
        .split("formal_ai_http_status=")
        .nth(1)?
        .split(|character: char| !character.is_ascii_digit())
        .find(|field| !field.is_empty())?
        .parse()
        .ok()
        .filter(|status| (100..=599).contains(status))
}

/// curl-backed transport used by read-only live retrieval.
#[derive(Debug, Clone, Copy, Default)]
pub struct CurlSourceTransport;

impl SourceTransport for CurlSourceTransport {
    fn get(&self, url: &str) -> Result<Vec<u8>, FetchError> {
        fetch_with_curl(url, &["--location"], "30", false)
    }
}

fn fetch_with_curl(
    url: &str,
    options: &[&str],
    timeout: &str,
    require_success_status: bool,
) -> Result<Vec<u8>, FetchError> {
    let maximum = cache_budget::policy()?.max_body_bytes.to_string();
    let mut command = Command::new("curl");
    command.args(options).args([
        "--fail",
        "--silent",
        "--show-error",
        // Stack Exchange always gzips its API responses; without this
        // the transport would hand callers compressed bytes that no
        // extractor can read (issue #991).
        "--compressed",
        "--max-time",
        timeout,
        "--max-filesize",
        &maximum,
        "--user-agent",
        USER_AGENT,
        // The status is written to *stderr* so it never mixes with the
        // captured bytes, and it is what separates "no such page" from
        // "this service is down".
        "--write-out",
        STATUS_TEMPLATE,
        "--",
        url,
    ]);
    let output = transport::bounded_output(
        &mut command,
        cache_budget::policy()?.max_body_bytes,
        cache_budget::policy()?.max_metadata_bytes,
    )?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    let status = http_status(&stderr);
    if !output.status.success()
        || (require_success_status && !status.is_some_and(|code| (200..300).contains(&code)))
    {
        if let Some(status) = status {
            return Err(FetchError::HttpStatus {
                url: url.to_owned(),
                status,
            });
        }
        return Err(FetchError::Transport(
            [
                "source_transport_curl_exit",
                &output.status.to_string(),
                stderr.trim(),
            ]
            .join(":"),
        ));
    }
    if output.stdout.len() > cache_budget::policy()?.max_body_bytes {
        return Err(FetchError::Transport(
            "source_body_budget_exceeded".to_owned(),
        ));
    }
    Ok(output.stdout)
}

/// Why a source could not be captured.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FetchError {
    InvalidUrl(String),
    OfflineCacheMiss(String),
    Transport(String),
    Cache(String),
    /// The service answered, and what it answered was a refusal for this URL.
    ///
    /// Issue #1138 plan 01 L6: `Transport` conflated "this page does not
    /// exist" with "this service is down", and the accessibility cache treats
    /// the second as a seven-day fact about the whole service. One Russian
    /// Wikipedia article that does not exist therefore blanked Wikipedia for
    /// every language and every subject. A refusal about one URL is now a
    /// separate kind of failure from a service that could not be reached.
    HttpStatus {
        /// The URL the status was observed for.
        url: String,
        /// The HTTP status the service answered with.
        status: u16,
    },
}

impl FetchError {
    /// Whether this failure says something about the *service* rather than
    /// about the one URL that was requested.
    ///
    /// A 404 or a 410 is the service working correctly and saying it has no
    /// such page; it must never be recorded as the service being unreachable.
    #[must_use]
    pub const fn speaks_for_the_service(&self) -> bool {
        !matches!(
            self,
            Self::HttpStatus {
                status: 404 | 410,
                ..
            } | Self::OfflineCacheMiss(_)
        )
    }

    /// The kind of failure, without the URL. Issue #1654: a search URL carries
    /// the user's query, so diagnostics name the kind and keep the message
    /// behind the payload custody opt-in.
    #[must_use]
    pub const fn kind(&self) -> &'static str {
        match self {
            Self::InvalidUrl(_) => "invalid_url",
            Self::OfflineCacheMiss(_) => "offline_cache_miss",
            Self::Transport(_) => "transport",
            Self::Cache(_) => "cache",
            Self::HttpStatus { .. } => "http_status",
        }
    }
}

impl Display for FetchError {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidUrl(url) => write!(formatter, "unsupported source URL: {url}"),
            Self::OfflineCacheMiss(url) => {
                let template =
                    crate::seed::localized_response("source-capture-offline-cache-miss", "en")
                        .ok_or(std::fmt::Error)?;
                formatter.write_str(&template.replace(concat!("{", "url", "}"), url))
            }
            Self::Transport(message) => write!(formatter, "source transport error: {message}"),
            Self::Cache(message) => write!(formatter, "source cache error: {message}"),
            Self::HttpStatus { url, status } => {
                write!(formatter, "source answered HTTP {status} for {url}")
            }
        }
    }
}

impl Error for FetchError {}

/// Exact fetched bytes plus provenance derived from the successful retrieval.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceCapture {
    source_url: String,
    fetched_at: String,
    sha256: String,
    cached: bool,
    bytes: Vec<u8>,
}

impl SourceCapture {
    /// Decode a registry capture without fetching, verifying its exact bytes and provenance.
    ///
    /// An absent URL returns `None`; duplicate entries, invalid timestamps or mismatched
    /// content digests return the existing cache error.
    pub fn from_seed_registry(url: &str, raw: &str) -> Result<Option<Self>, FetchError> {
        seed_captures::read_seed_capture(url, raw)
    }

    #[must_use]
    pub fn source_url(&self) -> &str {
        &self.source_url
    }

    #[must_use]
    pub fn fetched_at(&self) -> &str {
        &self.fetched_at
    }

    #[must_use]
    pub fn sha256(&self) -> &str {
        &self.sha256
    }

    #[must_use]
    pub const fn cached(&self) -> bool {
        self.cached
    }

    #[must_use]
    pub fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    #[must_use]
    pub fn trace_payload(&self) -> String {
        [
            self.source_url.as_str(),
            " fetched_at=",
            self.fetched_at.as_str(),
            " sha256=",
            self.sha256.as_str(),
            " cached=",
            if self.cached { "true" } else { "false" },
        ]
        .concat()
    }

    /// The same capture replayed from memory: identical URL, timestamp,
    /// digest and bytes, marked as a cache hit because nothing was fetched
    /// (issue #1163 R6, the formalized-page working memory).
    #[must_use]
    pub fn replayed(&self) -> Self {
        Self {
            cached: true,
            ..self.clone()
        }
    }

    /// Append evidence events that are backed by this capture.
    pub fn record(&self, log: &mut EventLog) {
        log.append("source:http", self.trace_payload());
        if self.cached {
            log.append("cache_hit", self.source_url.clone());
        }
    }
}

/// Cache-backed source client. Network fallback is disabled unless `online` is
/// explicitly enabled.
pub struct CachedSourceClient<T: SourceTransport> {
    cache_dir: PathBuf,
    transport: T,
    online: bool,
    now: fn() -> u64,
    ttl_seconds: u64,
}

impl<T: SourceTransport> CachedSourceClient<T> {
    #[must_use]
    pub fn new(cache_dir: impl Into<PathBuf>, transport: T) -> Self {
        Self {
            cache_dir: cache_dir.into(),
            transport,
            online: false,
            now: unix_now,
            ttl_seconds: DEFAULT_TTL_SECONDS,
        }
    }

    #[must_use]
    pub const fn with_online(mut self, online: bool) -> Self {
        self.online = online;
        self
    }

    #[must_use]
    pub const fn with_clock(mut self, now: fn() -> u64) -> Self {
        self.now = now;
        self
    }

    #[must_use]
    pub const fn with_ttl_seconds(mut self, ttl_seconds: u64) -> Self {
        self.ttl_seconds = ttl_seconds;
        self
    }

    pub fn fetch(&self, url: &str) -> Result<SourceCapture, FetchError> {
        self.fetch_with_ttl_seconds(url, self.ttl_seconds)
    }

    pub(crate) fn fetch_with_ttl_seconds(
        &self,
        url: &str,
        ttl_seconds: u64,
    ) -> Result<SourceCapture, FetchError> {
        validate_url(url)?;
        let online = self.online && !crate::solver_config::ephemeral_enabled();
        let (cache_root, metadata_path) = self.paths(url);
        match read_capture(url, &cache_root, &metadata_path) {
            Ok(Some(mut capture)) => {
                let fetched_at = capture.fetched_at.parse::<u64>().unwrap_or(0);
                let age = (self.now)().saturating_sub(fetched_at);
                if !online || age <= ttl_seconds {
                    capture.cached = true;
                    return Ok(capture);
                }
            }
            Ok(None) => {}
            Err(error) => return Err(error),
        }
        if !online {
            return Err(FetchError::OfflineCacheMiss(url.to_owned()));
        }

        note_network_retrieval();
        let bytes = self.transport.get(url)?;
        let capture = SourceCapture {
            source_url: url.to_owned(),
            fetched_at: format_timestamp((self.now)()),
            sha256: sha256_hex(&bytes),
            cached: false,
            bytes,
        };
        // Issue #1654: a read-only or over-budget cache must not discard a page
        // that was already fetched. The failure is logged and the live capture
        // is still returned, so the answer keeps its evidence.
        if let Err(error) = write_capture(&capture, &cache_root, &metadata_path) {
            let message = error.to_string();
            // The per-capture size bound protects the answer itself, not the
            // disk, so an oversized body stays a refusal.
            if cache_budget::refuses_capture(&message) {
                return Err(error);
            }
            crate::dialog_log::structured_log::event(
                "warn",
                "source_fetch",
                || "source_fetch.cache_write_failed".to_owned(),
                || serde_json::json!({"url": crate::dialog_log::structured_log::private_text(url), "cache_root": cache_root, "error": message}),
            );
        }
        Ok(capture)
    }

    /// `fetch`, plus the one question the plain read path could not ask: was
    /// this payload *forgotten* under a `rediscover:` edge, and can it be
    /// brought back (issue #1138 B7, plan 07 leaf 15, R710-R7)?
    ///
    /// A cache miss is exactly where a forgotten payload is next needed, so
    /// recovery belongs in the read path rather than in a maintenance command
    /// somebody has to remember to run. The reconstruction names the content
    /// address the edge was authorized to reacquire; this method then looks for
    /// that object in the content-addressed store, because a forgotten *event*
    /// does not mean a forgotten *object*. When the object is not there the
    /// original miss is returned unchanged — the reconstruction never invents a
    /// payload out of a fingerprint.
    ///
    /// # Errors
    /// Returns the underlying fetch failure when the miss could not be
    /// recovered, or the reconstruction's own refusal when the edge declined.
    pub fn fetch_with_reconstruction(
        &self,
        url: &str,
        tool: &str,
        events: &[crate::memory::MemoryEvent],
    ) -> Result<SourceCapture, FetchError> {
        let miss = match self.fetch(url) {
            Ok(capture) => return Ok(capture),
            Err(error) => error,
        };
        let Some(outcome) = crate::source_reconstruction::reconstruct_on_miss(
            events,
            tool,
            !self.online || crate::solver_config::ephemeral_enabled(),
        ) else {
            return Err(miss);
        };
        match outcome {
            crate::source_reconstruction::ReconstructionOutcome::Recovered { record } => {
                let (cache_root, _) = self.paths(url);
                let path = content_path(&cache_root, &record.observed_output_sha256);
                let Ok(bytes) =
                    cache_budget::read_bounded(&path, cache_budget::policy()?.max_body_bytes)
                else {
                    return Err(miss);
                };
                // The object is only a recovery if it still hashes to the
                // address the edge named; anything else is a different payload
                // wearing its name.
                let observed = sha256_hex(&bytes);
                if observed != record.observed_output_sha256 {
                    return Err(FetchError::Cache(format!(
                        "reconstruction_object_diverged:{observed}"
                    )));
                }
                Ok(SourceCapture {
                    source_url: url.to_owned(),
                    fetched_at: format_timestamp((self.now)()),
                    sha256: observed,
                    cached: true,
                    bytes,
                })
            }
            // R710-R7: today's bytes never replace historical evidence. The
            // divergence is reported and the stub is left exactly as it was.
            crate::source_reconstruction::ReconstructionOutcome::Diverged {
                retained_sha256,
                observed_sha256,
            } => Err(FetchError::Cache(format!(
                "reconstruction_diverged:{retained_sha256}:{observed_sha256}"
            ))),
            crate::source_reconstruction::ReconstructionOutcome::Unavailable { reason } => {
                Err(FetchError::Cache(reason))
            }
        }
    }

    fn paths(&self, url: &str) -> (PathBuf, PathBuf) {
        let root = self.cache_dir.join("source-cache");
        let key = cache_key(url);
        let metadata = root.join(format!("{key}.meta"));
        (root, metadata)
    }
}

pub(crate) fn validate_url(url: &str) -> Result<(), FetchError> {
    let authority = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"));
    if authority.is_some_and(|rest| {
        !rest.is_empty()
            && !rest.starts_with('/')
            && !rest.chars().any(char::is_control)
            && !rest.chars().any(char::is_whitespace)
    }) {
        Ok(())
    } else {
        Err(FetchError::InvalidUrl(url.to_owned()))
    }
}

fn read_capture(
    expected_url: &str,
    cache_root: &Path,
    metadata_path: &Path,
) -> Result<Option<SourceCapture>, FetchError> {
    match fs::symlink_metadata(metadata_path) {
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(cache_error(metadata_path, &error)),
    }
    let metadata = String::from_utf8(cache_budget::read_bounded(
        metadata_path,
        cache_budget::policy()?.max_metadata_bytes,
    )?)
    .map_err(|error| FetchError::Cache(error.to_string()))?;
    let mut lines = metadata.lines();
    let version = lines.next();
    if !matches!(
        version,
        Some(CACHE_FORMAT_VERSION | LEGACY_CACHE_FORMAT_VERSION)
    ) {
        return Err(cache_diagnostic(
            "source_cache_unsupported_metadata",
            metadata_path,
        ));
    }
    let source_url = field(lines.next(), "url", metadata_path)?;
    let fetched_at = field(lines.next(), "fetched_at", metadata_path)?;
    let recorded_sha256 = field(lines.next(), "sha256", metadata_path)?;
    if source_url != expected_url {
        return Err(cache_diagnostic("source_cache_url_mismatch", metadata_path));
    }
    if !is_sha256_hex(&recorded_sha256) {
        return Err(cache_diagnostic(
            "source_cache_invalid_content_hash",
            metadata_path,
        ));
    }
    let body_path = if version == Some(CACHE_FORMAT_VERSION) {
        content_path(cache_root, &recorded_sha256)
    } else {
        metadata_path.with_extension("body")
    };
    let bytes = cache_budget::read_bounded(&body_path, cache_budget::policy()?.max_body_bytes)?;
    let actual_sha256 = sha256_hex(&bytes);
    if actual_sha256 != recorded_sha256 {
        return Err(cache_diagnostic(
            "source_cache_content_hash_mismatch",
            &body_path,
        ));
    }
    Ok(Some(SourceCapture {
        source_url,
        fetched_at,
        sha256: actual_sha256,
        cached: true,
        bytes,
    }))
}

fn field(line: Option<&str>, name: &str, path: &Path) -> Result<String, FetchError> {
    line.and_then(|line| line.strip_prefix(&format!("{name}=")))
        .map(str::to_owned)
        .ok_or_else(|| {
            FetchError::Cache(
                [
                    "source_cache_missing_field",
                    name,
                    &path.display().to_string(),
                ]
                .join(":"),
            )
        })
}

fn write_capture(
    capture: &SourceCapture,
    cache_root: &Path,
    metadata_path: &Path,
) -> Result<(), FetchError> {
    let body_path = content_path(cache_root, &capture.sha256);
    let body_tmp = unique_temp_path(&body_path);
    let metadata_tmp = unique_temp_path(metadata_path);
    let metadata = [
        CACHE_FORMAT_VERSION,
        "\nurl=",
        capture.source_url.as_str(),
        "\nfetched_at=",
        capture.fetched_at.as_str(),
        "\nsha256=",
        capture.sha256.as_str(),
        "\n",
    ]
    .concat();
    let admission = cache_budget::admit(
        cache_root,
        metadata_path,
        &body_path,
        &capture.bytes,
        metadata.len(),
    )?;
    let action = (|| {
        let body_stage = if admission.reuse_body {
            None
        } else {
            Some(cache_budget::CaptureStage::write(body_tmp, &capture.bytes)?)
        };
        let metadata_stage = cache_budget::CaptureStage::write(metadata_tmp, metadata.as_bytes())?;
        if let Some(stage) = body_stage {
            stage.publish(&body_path)?;
        }
        metadata_stage.publish(metadata_path)
    })();
    let cleanup = admission.finish();
    match (action, cleanup) {
        (Err(primary), Err(cleanup)) => Err(FetchError::Cache(source_diagnostic(
            "source-cache-cleanup-diagnostic",
            &[
                ("primary", &primary.to_string()),
                ("cleanup", &cleanup.to_string()),
            ],
        ))),
        (Err(primary), Ok(())) => Err(primary),
        (Ok(()), result) => result,
    }
}

fn content_path(cache_root: &Path, sha256: &str) -> PathBuf {
    cache_root.join("objects").join(format!("{sha256}.body"))
}

fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn unique_temp_path(path: &Path) -> PathBuf {
    let id = TEMP_FILE_ID.fetch_add(1, Ordering::Relaxed);
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    path.with_extension(format!("{extension}.{}.{}.tmp", std::process::id(), id))
}

/// Render source-client diagnostics through the canonical one-pass seed formatter.
///
/// This also serves source-included contract controls through the production module.
#[must_use]
pub fn source_diagnostic(key: &str, values: &[(&str, &str)]) -> String {
    crate::seed::agentic_message(key, values)
}

fn cache_error(path: &Path, error: &io::Error) -> FetchError {
    FetchError::Cache(format!("{}: {error}", path.display()))
}

fn cache_diagnostic(code: &str, path: &Path) -> FetchError {
    FetchError::Cache([code, &path.display().to_string()].join(":"))
}

#[must_use]
pub fn sha256_hex(bytes: &[u8]) -> String {
    hex_lower(&Sha256::digest(bytes))
}

/// Render digest bytes in the lowercase hexadecimal every pin in this
/// repository is written in.
///
/// `sha2` 0.10 returned a `GenericArray`, which implemented `LowerHex`, so a
/// digest could be rendered with `format!("{:x}", ..)` wherever one was taken
/// -- and it was, in nine places. `sha2` 0.11 returns a `hybrid_array::Array`,
/// which does not, and the nine places all stopped compiling at once. Rather
/// than write the same loop nine times, the encoding lives here, beside the
/// digest helper the crate already exported.
#[must_use]
pub fn hex_lower(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_secs())
}

fn format_timestamp(seconds: u64) -> String {
    // Unix seconds are real, timezone-independent, and losslessly replayable.
    format!("{seconds}")
}
