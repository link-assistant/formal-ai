// Run many tasks without oversubscribing the machine: the background-worker
// discipline for the JavaScript side (architect note 2026-12-12, bun-first and
// concurrency).
//
// A burst of independent async tasks runs through a pool of background workers
// whose count never exceeds the machine's cores, so more tasks than cores never
// start at once. The pool is chosen by the caller and names no project, task, or
// runtime: it serves any set of independent tasks, and the worker count is read
// from the machine itself.

import os from 'node:os';

/**
 * The number of parallel background workers to use: never more than the
 * machine's cores, and never fewer than one. The count is read from the machine,
 * so the same code adapts to any host.
 * @returns {number}
 */
export function workerCount() {
  const cores = typeof os.availableParallelism === 'function'
    ? os.availableParallelism()
    : os.cpus().length;
  return Math.max(1, cores);
}

/**
 * Run every task through a pool of at most `limit` background workers and return
 * one settled result per task in the original order, exactly as `Promise.allSettled`
 * would, so a caller can tell fulfilled results from rejections without the burst
 * failing as a whole. The pool never grows past the machine's cores: `limit` only
 * lowers the worker count, never raises it above `workerCount()`.
 * @param {Array<() => Promise<unknown>>} tasks one thunk per task; each is started
 *   by a worker, never all at once
 * @param {number} [limit] an upper bound on workers, capped at `workerCount()`
 * @returns {Promise<Array<{status: 'fulfilled', value: unknown} | {status: 'rejected', reason: unknown}>>}
 */
export async function settleWithWorkers(tasks, limit) {
  const workers = Math.max(1, Math.min(limit ?? workerCount(), workerCount()));
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const index = next;
      next += 1;
      try {
        results[index] = { status: 'fulfilled', value: await tasks[index]() };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}