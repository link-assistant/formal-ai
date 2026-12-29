import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { workflowJobs } from '../../../scripts/lib/ci-speed-workflows.mjs';

const workflow = readFileSync('.github/workflows/coverage.yml', 'utf8');
function checkBootstrap(source) {
  const producer = workflowJobs(source).find(job => job.id === 'browser-coverage-shard');
  assert.ok(producer);
  assert.equal(producer.timeout, '15');
  assert.match(producer.body, /shard: \[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16\]/u);
  assert.match(producer.body, /uses: \.\/\.github\/actions\/setup-bun-verified[\s\S]*?bun-version-file: \.bun-version/u);
  const install = producer.body.indexOf('run: bun install --frozen-lockfile --ignore-scripts');
  const measure = producer.body.indexOf('npm run coverage:web -- run');
  assert.ok(install >= 0 && measure > install);
  assert.match(producer.body, /if-no-files-found: error/u);
  assert.match(source, /run: rust-script scripts\/check-coverage-ratchet.rs --only browser/u);
}

function mutateWorkflowJob(source, jobId, before, after) {
  const matches = workflowJobs(source).filter(job => job.id === jobId);
  assert.equal(matches.length, 1, 'Mutation requires one selected job');
  const body = matches[0].body;
  assert.equal(source.split(body).length, 2, 'Selected job body must be unique');
  assert.equal(body.split(before).length, 2, 'Mutation requires one exact occurrence');
  return source.replace(body, body.replace(before, after));
}

test('every browser shard installs the actual frozen dependencies before its complete test inventory', () => {
  checkBootstrap(workflow);
  for (const modified of [
    mutateWorkflowJob(workflow, 'browser-coverage-shard', 'run: bun install --frozen-lockfile --ignore-scripts', 'run: true'),
    mutateWorkflowJob(workflow, 'browser-coverage-shard', 'bun-version-file: .bun-version', 'bun-version: latest'),
    mutateWorkflowJob(workflow, 'browser-coverage-shard', 'shard: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]', 'shard: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]'),
  ]) assert.throws(() => checkBootstrap(modified));
});
