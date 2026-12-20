//! Run many tasks without oversubscribing the machine: the background-worker
//! discipline for the Rust side (architect note 2026-12-12, concurrency). Rust
//! twin of `js/agentic/worker_pool.mjs`.
//!
//! A burst of independent tasks runs through a pool of workers whose count never
//! exceeds the machine's cores, so more tasks than cores never run at once. The
//! pool is chosen by the caller and names no project, task, or runtime: it
//! serves any set of independent tasks, and the worker count is read from the
//! machine itself.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;

/// The number of parallel background workers to use: never more than the
/// machine's cores, and never fewer than one. The count is read from the
/// machine, so the same code adapts to any host. Mirrors `fn worker_count`.
pub fn worker_count() -> usize {
    thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(1)
        .max(1)
}

/// Run every task through a pool of at most `limit` workers and return one
/// result per task in the original order, so a failing task never fails the
/// whole burst. The pool never grows past the machine's cores: `limit` only
/// lowers the worker count, never raises it above `worker_count()`. Mirrors
/// `fn settle_with_workers`.
pub fn settle_with_workers<T, E, F>(tasks: Vec<F>, limit: usize) -> Vec<Result<T, E>>
where
    F: Fn() -> Result<T, E> + Send + Sync + 'static,
    T: Send,
    E: Send,
{
    let total = tasks.len();
    let workers = limit.clamp(1, worker_count());
    let tasks = Arc::new(tasks);
    let next = Arc::new(AtomicUsize::new(0));
    let mut pairs = thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                let tasks = Arc::clone(&tasks);
                let next = Arc::clone(&next);
                scope.spawn(move || {
                    let mut mine = Vec::new();
                    loop {
                        let index = next.fetch_add(1, Ordering::SeqCst);
                        if index >= total {
                            break;
                        }
                        mine.push((index, (tasks[index])()));
                    }
                    mine
                })
            })
            .collect();
        let mut collected = Vec::new();
        for handle in handles {
            if let Ok(mine) = handle.join() {
                collected.extend(mine);
            }
        }
        collected
    });
    pairs.sort_unstable_by_key(|(index, _)| *index);
    pairs.into_iter().map(|(_, result)| result).collect()
}
