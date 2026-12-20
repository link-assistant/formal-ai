import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, mkdtempSync, rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import YAML from 'yaml';
const fixture = new URL('./fixtures/hosted-javascript-5ce44145/', import.meta.url);
const read = file => readFileSync(new URL(file, fixture), 'utf8');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// Historical cohorts are frozen inventories captured before newer suite files
// existed; they must never drift with `rust/tests/web`. The current tree adds
// orchestrated-command-reroute-gap.test.mjs, issue-865-function-application
// .test.mjs, and destructive-command-guard.test.mjs after the
// 922-observation cohorts were recorded, so replay keeps the fixture
// inventory internally consistent and lets the scheduling probe cover the
// live file list.
const UNOBSERVED_AFTER_COHORTS = new Set([
  'rust/tests/web/issue-865-function-application.test.mjs',
  'rust/tests/web/orchestrated-command-reroute-gap.test.mjs',
  'rust/tests/web/destructive-command-guard.test.mjs',
]);
const observedFiles = rows => {
  assert.deepEqual(rows.map(row => row.file).sort(), [...new Set(rows.map(row => row.file))].sort(),
    'every observation names a distinct suite file');
  return new Set(rows.map(row => row.file));
};

test('the terminal 5ce cohort retains every observed owner and both budget warnings', () => {
  const identity = JSON.parse(read('identity.json'));
  const run = JSON.parse(read('run-observation.json'));
  const raw = read('durations.jsonl'), rows = raw.trim().split('\n').map(JSON.parse);
  assert.equal(run.id, 45262786254);
  assert.equal(run.head_sha, identity.sourceCommit);
  assert.equal(run.conclusion, 'success');
  assert.equal(identity.testedMergeCommit, 'accd42df3b138d547c2d39667cc444ef21e65d70');
  assert.equal(identity.completeObservations, 922);
  assert.equal(rows.length, 922);
  const inventory = observedFiles(rows);
  for (const name of UNOBSERVED_AFTER_COHORTS) assert.equal(inventory.has(name), false);
  assert(rows.every(row => row.complete && row.result === 'completed'
    && identity.jobs.some(job => job.job === row.job && job.conclusion === 'success')));
  assert.deepEqual(identity.warnings.map(row => row.shard), [2, 9]);
  assert.equal(hash(raw), identity.durationsSha256);
  const prior = read('prior-scheduling-floor.lino');
  assert.equal(hash(prior), identity.priorSchedulingFloorSha256);
  assert.equal(prior, readFileSync('data/meta/javascript-test-durations.lino', 'utf8'),
    'capacity repair must preserve every existing scheduling weight and fallback');
  assert.equal(identity.executionProof, false);
});

test('the smallest finite capacity repair fits all retained observations without extending a budget', {timeout: 15000}, () => {
  const directory = mkdtempSync(join(tmpdir(), 'javascript-capacity-'));
  try {
    const output = join(directory, 'report.json');
    const child = spawnSync(process.execPath,
      ['--max-old-space-size=128', 'experiments/issue-1580/probe-hosted-javascript-capacity.mjs', output],
      {encoding: 'utf8', timeout: 10000, maxBuffer: 65536});
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    const report = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(report.candidateLimit, 8);
    assert.equal(report.candidates.length, 8);
    // 922 cohort observations plus the three suite files added after the
    // hosted cohorts were captured (orchestrated-command-reroute-gap,
    // issue-865-function-application, and destructive-command-guard); the
    // probe schedules the live inventory.
    assert.equal(report.sourceOwners, 922 + UNOBSERVED_AFTER_COHORTS.size);
    assert.equal(report.executionProof, false);
    const job = YAML.parse(readFileSync('.github/workflows/layered-ci.yml', 'utf8')).jobs.js;
    assert.deepEqual(job.strategy.matrix.shard, Array.from({length: report.selectedCount}, (_, index) => index + 1));
    assert.equal(report.selectedCount, 12);
    assert.equal(report.sourceRun, 45334688742);
    // Preserve the previous thirteen-cohort result as a historical control.
    const historical = report.candidates.filter(row => row.constraints.exactPartition
      && row.constraints.longestFirst && row.constraints.deterministic && row.constraints.unchangedDeadline
      && row.results.filter(item => !item.name.endsWith('aa84dfc2')
        && !item.name.endsWith('5c6cedff')).every(item => item.maximumSeconds <= 270));
    assert.equal(historical[0].count, 10);
    const withoutLatest = report.candidates.filter(row => Object.entries(row.constraints)
      .every(([name, holds]) => name === 'retainedCohorts' || holds)
      && row.results.filter(item => !item.name.endsWith('5c6cedff')).every(item => item.maximumSeconds <= 270));
    assert.equal(withoutLatest[0].count, 11);
    assert.equal(report.selectedCount, Math.min(...report.candidates.filter(row => row.fits).map(row => row.count)));
    for (const step of job.steps.filter(step => step.env?.SHARDS !== undefined))
      assert.equal(step.env.SHARDS, report.selectedCount);
    const execute = job.steps.find(step => step.name === 'Run this shard of the JavaScript suites');
    assert.equal(execute.env.TEST_BUDGET_SECONDS, 360);
    assert.equal(execute.env.TEST_WARN_RATIO_PERCENT, 75);
    const before = report.candidates.find(row => row.count === 9);
    assert.equal(before.fits, false, 'negative control must reproduce the warning condition');
    const old = before.results.find(row => row.name.endsWith('5ce44145'));
    assert.deepEqual(old.loads.map((seconds, index) => seconds > 270 ? index + 1 : null).filter(Boolean), [2, 9]);
    const after = report.candidates.find(row => row.count === report.selectedCount);
    assert.equal(after.results.length, 15);
    const eleven = report.candidates.find(row => row.count === 11);
    assert.equal(eleven.fits, false);
    const observed = eleven.results.find(row => row.name.endsWith('5c6cedff'));
    assert(observed.loads[1] > 270, 'replay retains the warning in group 2');
    const ten = report.candidates.find(row => row.count === 10);
    assert.equal(ten.fits, false);
    const latest = ten.results.find(row => row.name.endsWith('aa84dfc2'));
    assert.deepEqual(latest.loads.map((seconds, index) => seconds > 270 ? index + 1 : null).filter(Boolean), [9, 10]);
    assert(Object.values(after.constraints).every(Boolean));
    assert(after.conservativeQueues.every(seconds => seconds < 360));
    assert(after.results.every(row => row.maximumSeconds <= 270));
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

for (const [commit, id, testedMerge, groups, warning] of [
  ['aa84dfc2', 45271423335, '3c887a7ac57dd0dcbd685cace9b650ca29b8b4ad', 10, 9],
  ['5c6cedff', 45334688742, '2fe601727eefaa43980796d37b02a168847c62a8', 11, 2],
]) test(`the terminal ${commit} cohort retains each owner and the actual warning`, () => {
  const fixture = new URL(`./fixtures/hosted-javascript-${commit}/`, import.meta.url);
  const read = file => readFileSync(new URL(file, fixture), 'utf8');
  const identity = JSON.parse(read('identity.json'));
  const run = JSON.parse(read('run-observation.json'));
  const raw = read('durations.jsonl'), rows = raw.trim().split('\n').map(JSON.parse);
  assert.equal(run.id, id);
  assert.equal(run.head_sha, identity.sourceCommit);
  assert.equal(run.conclusion, 'success');
  assert.equal(identity.testedMergeCommit, testedMerge);
  assert.equal(identity.completeObservations, 922);
  assert.equal(rows.length, 922);
  const inventory = observedFiles(rows);
  for (const name of UNOBSERVED_AFTER_COHORTS) assert.equal(inventory.has(name), false);
  assert(rows.every(row => row.complete && row.result === 'completed'
    && identity.jobs.some(job => job.job === row.job && job.conclusion === 'success')));
  assert.equal(identity.jobs.length, groups);
  assert.deepEqual(identity.warnings.map(row => row.shard), [warning]);
  assert.equal(hash(raw), identity.durationsSha256);
  const prior = read('prior-scheduling-floor.lino');
  assert.equal(hash(prior), identity.priorSchedulingFloorSha256);
  assert.equal(prior, readFileSync('data/meta/javascript-test-durations.lino', 'utf8'));
  assert.equal(identity.executionProof, false);
});
