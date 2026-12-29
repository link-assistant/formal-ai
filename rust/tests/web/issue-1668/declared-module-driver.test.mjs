// Issue #1668 G133: the sub-agent task `Create a JavaScript file sum.mjs that
// exports a function sum(a, b) returning a + b.` driven through the actual
// dogfood driver (experiments/js_dogfood/drive.mjs) in a scratch workspace.
// The planner owns the closed arithmetic declaration, so the driver admits
// only its own steps: read the module, write the declared function to it and
// run the language's syntax check. A request with unconsumed scope still
// writes nothing.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { planChatStep } from '../../../../js/agentic/planner.mjs';
import { drive } from '../../../../experiments/js_dogfood/drive.mjs';

await installNodeHost(new WorkerHost());

const TASK = 'Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.';

async function inWorkspace(run) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'issue-1668-declared-module-')));
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the declared module is written, checked and exports the stated function', { timeout: 60000 }, () => inWorkspace(async (root) => {
  const result = await drive(planChatStep, root, TASK, { steps: 8 });
  assert.equal(readFileSync(join(root, 'sum.mjs'), 'utf8'), 'export function sum(a, b) {\n  return a + b;\n}\n');
  const { sum } = await import(pathToFileURL(join(root, 'sum.mjs')).href);
  assert.equal(sum(2, 3), 5);
  assert.match(result.answer ?? '', /^Created and verified `sum\.mjs`/u, JSON.stringify(result));
  assert.doesNotMatch(result.answer, /not complete|contradicted/u);
}));

for (const request of [TASK + ' Deploy it.', 'Do not write. ' + TASK, TASK.replace('JavaScript', 'Python')]) {
  test('unconsumed scope writes nothing: ' + request, { timeout: 60000 }, () => inWorkspace(async (root) => {
    await drive(planChatStep, root, request, { steps: 8 });
    assert.equal(existsSync(join(root, 'sum.mjs')), false);
    assert.deepEqual(readdirSync(root), []);
  }));
}
