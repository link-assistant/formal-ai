//! Cooperative, default-on dreaming for the core server runtime.
//!
//! The worker never runs while a foreground request is active and waits for a
//! real idle window after the latest request. Without persisted issue-494
//! consent it may retain newly learned amendments/patterns but strips every
//! deletion action, so background learning is default-on while freeing remains
//! default-off.

use std::io;
use std::path::Path;
use std::sync::Once;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::dreaming::{DreamingOutcome, apply_dreaming_plan};
use crate::memory::MemoryStore;
use crate::storage_policy::{auto_free_space_enabled, plan_for_real_storage};

pub mod reported_learning;

const DEFAULT_IDLE_SECONDS: u64 = 60;
const DEFAULT_INTERVAL_SECONDS: u64 = 6 * 60 * 60;

static ACTIVE_FOREGROUND: AtomicUsize = AtomicUsize::new(0);
static LAST_FOREGROUND_SECONDS: AtomicU64 = AtomicU64::new(0);
static START: Once = Once::new();

/// Guard one foreground operation. Dropping it wakes the idle clock and lets
/// the low-priority worker yield cooperatively on every supported platform.
pub struct ForegroundActivity;

impl ForegroundActivity {
    #[must_use]
    pub fn begin() -> Self {
        ACTIVE_FOREGROUND.fetch_add(1, Ordering::SeqCst);
        LAST_FOREGROUND_SECONDS.store(now_seconds(), Ordering::SeqCst);
        Self
    }
}

impl Drop for ForegroundActivity {
    fn drop(&mut self) {
        LAST_FOREGROUND_SECONDS.store(now_seconds(), Ordering::SeqCst);
        ACTIVE_FOREGROUND.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Whether the core has no foreground work and has passed the idle threshold.
#[must_use]
pub fn core_is_idle(idle_for: Duration) -> bool {
    if ACTIVE_FOREGROUND.load(Ordering::SeqCst) != 0 {
        return false;
    }
    now_seconds().saturating_sub(LAST_FOREGROUND_SECONDS.load(Ordering::SeqCst))
        >= idle_for.as_secs()
}

/// Start the one-per-process core worker.
///
/// Dreaming is **default-on**: it only stays off when `FORMAL_AI_DREAMING` is
/// explicitly set to a false spelling (`0`/`off`/`false`/`no`; issue #1181).
/// The worker uses the same default shared memory path as every foreground
/// surface.
pub fn start_core_dreaming() {
    if dreaming_disabled() {
        return;
    }
    let path = crate::shared_memory::shared_memory_path();
    START.call_once(|| {
        LAST_FOREGROUND_SECONDS.store(now_seconds(), Ordering::SeqCst);
        std::thread::Builder::new()
            .name(String::from("formal-ai-dreaming"))
            .spawn(move || {
                lower_current_thread_priority();
                let mut failures = crate::bounded_retry::FailureBudget::default();
                // The full pass rests for the interval after it runs; the
                // reported-conversation queue (issue #1668) is drained on every
                // idle window in between, so a report is learned from within
                // minutes rather than hours.
                let mut next_full_run = now_seconds();
                loop {
                    std::thread::sleep(Duration::from_secs(DEFAULT_IDLE_SECONDS));
                    if !core_is_idle(Duration::from_secs(DEFAULT_IDLE_SECONDS)) {
                        continue;
                    }
                    let result = if now_seconds() >= next_full_run {
                        next_full_run = now_seconds() + DEFAULT_INTERVAL_SECONDS;
                        run_core_dreaming_once(&path).map(|_| ())
                    } else {
                        drain_reported_conversations(&path).map(|_| ())
                    };
                    match result {
                        Ok(()) => failures.succeeded(),
                        Err(error) => {
                            crate::diagnostic!("error"; "[dreaming] background run failed: {error}");
                            if failures.failed() {
                                crate::diagnostic!("error"; "[dreaming] retry budget exhausted; background worker stopped");
                                return;
                            }
                        }
                    }
                }
            })
            .expect("spawn core dreaming worker");
    });
}

/// Drop the calling thread to the lowest OS scheduling priority so dreaming
/// work never competes with foreground request handling (issue #540 §6). Best
/// effort: an unsupported platform simply keeps the default priority — the
/// cooperative [`core_is_idle`] gate still applies either way.
fn lower_current_thread_priority() {
    let _ = thread_priority::set_current_thread_priority(thread_priority::ThreadPriority::Min);
}

/// Execute one idle run, exposed for deterministic integration tests.
///
/// The run yields cooperatively: if a foreground request arrives between the
/// planning and application steps, the run aborts without writing anything and
/// returns an empty outcome, so dreaming never delays live traffic.
pub fn run_core_dreaming_once(memory_path: &Path) -> io::Result<DreamingOutcome> {
    drain_reported_conversations(memory_path)?;
    let mut store = MemoryStore::load_from_file(memory_path)?;
    let mut plan = plan_for_real_storage(&store, memory_path, 0)?;
    if !auto_free_space_enabled(memory_path) {
        plan.actions.clear();
        plan.selected_reclaim_bytes = 0;
    }
    // Mid-run cancellation point: planning is the expensive half, so check the
    // foreground gate again before mutating and persisting the store.
    if ACTIVE_FOREGROUND.load(Ordering::SeqCst) != 0 {
        return Ok(DreamingOutcome::default());
    }
    let outcome = apply_dreaming_plan(&mut store, &plan);
    if outcome.removed_events > 0
        || outcome.learned_amendments > 0
        || outcome.learned_patterns > 0
        || outcome.learned_algorithm_candidates > 0
        || outcome.recorded_failures > 0
        || outcome.recorded_trials > 0
    {
        store.save_to_file(memory_path)?;
        // Keep the composed meta-recipe artifact in step with the amendments
        // that shape solving (issue #540 §1): the recipe next to the memory
        // log always reflects the currently retained amendment set.
        let recipe = crate::dreaming::compose_recipe_with_amendments(store.events());
        let recipe_path = memory_path.with_extension("recipe.lino");
        crate::memory::write_locked_atomic(&recipe_path, &recipe)?;
    }
    let anticipation = crate::anticipation::run_idle_anticipation(memory_path, &mut store)?;
    if anticipation.recorded_events() > 0 {
        store.save_to_file(memory_path)?;
    }
    write_learning_cycle_record(memory_path)?;
    Ok(outcome)
}

/// Learn from the conversations users reported since the last pass (issue
/// #1668), yielding as soon as a foreground request arrives.
///
/// # Errors
///
/// Returns an error when the queue or its record cannot be read or written.
pub fn drain_reported_conversations(
    memory_path: &Path,
) -> io::Result<reported_learning::DrainOutcome> {
    let outcome = reported_learning::drain(memory_path, || {
        ACTIVE_FOREGROUND.load(Ordering::SeqCst) != 0
    })?;
    if outcome.processed + outcome.rejected > 0 {
        crate::diagnostic!(
            "info";
            "[dreaming] learned from {} reported conversation(s): {} rule proposal(s), {} rejected",
            outcome.processed,
            outcome.rule_proposals,
            outcome.rejected
        );
    }
    Ok(outcome)
}

/// The proposal-only learning-cycle record every idle run leaves next to the
/// memory log (issue #701 §5), in a shape the next promotion run reads.
///
/// Running the loop periodically is what makes it a loop rather than a one-off
/// script, but "periodically" must not mean "unattended adoption": the run
/// replays the optional frontier beside the memory log, derives candidates,
/// validates them on held-out prompts and writes a reviewable record. It never writes a
/// seed file, so promotion stays behind the issue-#656 gate. `formal-ai improve
/// --promote --memory <path>` discovers this sidecar and feeds its embedded
/// proposal blocks to the canonical gate replay; it is not a write-only report.
pub fn write_learning_cycle_record(memory_path: &Path) -> io::Result<()> {
    let input = memory_path.with_extension("learning-frontier.lino");
    let document = match std::fs::read_to_string(input) {
        Ok(document) => document,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error),
    };
    let run = crate::learning_cycle::google_trends_learning_cycle(&document);
    let path = learning_cycle_record_path(memory_path);
    crate::memory::write_locked_atomic(&path, &format!("{}\n", run.links_notation()))
}

/// Where [`write_learning_cycle_record`] writes, given the memory log path.
#[must_use]
pub fn learning_cycle_record_path(memory_path: &Path) -> std::path::PathBuf {
    memory_path.with_extension("learning-cycle.lino")
}

/// Whether the `FORMAL_AI_DREAMING` opt-out is in force. Dreaming is
/// default-on; only an explicit false spelling (`0`/`off`/`false`/`no`, any
/// case) disables it.
#[must_use]
pub fn dreaming_disabled() -> bool {
    crate::cli_env::flag_disabled("FORMAL_AI_DREAMING")
}

fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
