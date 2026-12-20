---
bump: minor
---

### Added
- Agent dispatch now runs its task burst through a core-count-capped worker pool. `workerCount` reads the machine's available parallelism (clamped to at least one) and `settleWithWorkers` runs the dispatch thunks through a pool that never holds more workers than there are cores, settling results in the original order like `Promise.allSettled`. This bounds concurrency to the host so a wide dispatch cannot oversubscribe the machine.

### Changed
- The JavaScript run and serve path now uses Bun. `serve:js` starts the server with `bun`, and `check:server-parity` spawns the server through the active runtime, so the debugging and parity lanes run on the same runtime the project targets. The ordered JavaScript test lane stays on the node test runner until its scheduler is ported, which is tracked as the next Bun-first step.