// The background-worker discipline (architect note 2026-12-12, bun-first and
// concurrency): a burst of tasks runs through a pool whose worker count never
// exceeds the machine's cores, so more tasks than cores never start at once.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import os from 'node:os';

import { installHost } from '../../../../js/agentic/host.mjs';
import { workerCount, settleWithWorkers } from '../../../../js/agentic/worker_pool.mjs';

const CORES = typeof os.availableParallelism === 'function'
  ? os.availableParallelism()
  : os.cpus().length;

// workerCount() reads the machine's parallelism through the installed host, so
// the suite installs a host reporting the real core count, exactly as the
// production host in js/agentic/node-host.mjs does.
installHost({ coreCount: () => CORES });

/** A task that records how many tasks are in flight at its peak. */
function trackingTask(state) {
  return async () => {
    state.inFlight += 1;
    state.peak = Math.max(state.peak, state.inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    state.inFlight -= 1;
    return true;
  };
}

describe('workerCount', () => {
  it('is never more than the machine cores and never fewer than one', () => {
    assert.equal(workerCount(), Math.max(1, CORES));
  });
});

describe('settleWithWorkers', () => {
  it('returns one fulfilled result per task in the original order', async () => {
    const tasks = [1, 2, 3].map((value) => async () => value * 10);
    const settled = await settleWithWorkers(tasks);
    assert.deepEqual(settled, [
      { status: 'fulfilled', value: 10 },
      { status: 'fulfilled', value: 20 },
      { status: 'fulfilled', value: 30 },
    ]);
  });

  it('captures a rejection without failing the whole burst', async () => {
    const tasks = [
      async () => 'ok',
      async () => { throw new Error('boom'); },
    ];
    const settled = await settleWithWorkers(tasks);
    assert.equal(settled[0].status, 'fulfilled');
    assert.equal(settled[0].value, 'ok');
    assert.equal(settled[1].status, 'rejected');
    assert.equal(settled[1].reason.message, 'boom');
  });

  it('never runs more tasks than the worker count at once', async () => {
    const state = { inFlight: 0, peak: 0 };
    const taskCount = workerCount() * 3 + 2;
    const tasks = Array.from({ length: taskCount }, () => trackingTask(state));
    const settled = await settleWithWorkers(tasks);
    assert.equal(settled.length, taskCount);
    assert.ok(settled.every((result) => result.status === 'fulfilled'));
    assert.ok(state.peak <= workerCount(), `peak ${state.peak} exceeded worker count ${workerCount()}`);
  });

  it('honours a lower limit', async () => {
    const state = { inFlight: 0, peak: 0 };
    const tasks = Array.from({ length: 8 }, () => trackingTask(state));
    await settleWithWorkers(tasks, 2);
    assert.ok(state.peak <= 2, `peak ${state.peak} exceeded the limit 2`);
  });

  it('never raises the worker count above the machine cores', async () => {
    const state = { inFlight: 0, peak: 0 };
    const tasks = Array.from({ length: workerCount() * 2 + 1 }, () => trackingTask(state));
    await settleWithWorkers(tasks, workerCount() + 5);
    assert.ok(state.peak <= workerCount(), `peak ${state.peak} exceeded worker count ${workerCount()}`);
  });

  it('returns an empty result for no tasks', async () => {
    assert.deepEqual(await settleWithWorkers([]), []);
  });
});