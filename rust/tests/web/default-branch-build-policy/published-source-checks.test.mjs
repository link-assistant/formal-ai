import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import YAML from 'yaml';
import { evaluate } from './workflow-expression.mjs';

const workflow = YAML.parse(readFileSync('.github/workflows/release.yml', 'utf8'));
const sha = '5993e37eb4557dde0f515d54ee3070b81f0474be';
const tag = 'v0.359.8';

async function dispatch(commitSha) {
  const calls = [];
  const job = workflow.jobs['dispatch-published-source-checks'];
  assert.ok(job, 'the verified publication schedules an exact-source check');
  const github = {
    rest: { repos: { getCommit: async request => {
      assert.equal(request.ref, `refs/tags/${tag}`);
      return { data: { sha: commitSha } };
    } } },
    request: async (route, parameters) => {
      calls.push({ route, ...parameters });
      return { status: 200, data: { workflow_run_id: 123 } };
    },
  };
  const result = runInNewContext(`(async () => {\n${job.steps[0].with.script}\n})()`, {
    github, core: { notice() {} }, context: { repo: { owner: 'link-assistant', repo: 'formal-ai' } },
    process: { env: { PUBLISHED_SOURCE_SHA: sha, PUBLISHED_SOURCE_TAG: tag } },
  });
  return { calls, result };
}

test('checked publication dispatch targets the version tag and names the exact source SHA', async () => {
  const { calls, result } = await dispatch(sha);
  await result;
  assert.equal(calls.length, 1);
  const [request] = calls;
  assert.equal(request.route, 'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches');
  assert.equal(request.workflow_id, 'release.yml');
  assert.equal(request.ref, tag);
  assert.deepEqual({ ...request.inputs }, { mode: 'checks', release_mode: 'checks', 'published-source-sha': sha });
  const job = workflow.jobs['dispatch-published-source-checks'];
  assert.deepEqual(job.concurrency, {
    group: 'published-source-checks-${{ needs.auto-release.outputs.pages_sha || needs.manual-release.outputs.pages_sha || github.run_id }}',
    'cancel-in-progress': false,
  });
  assert.deepEqual(job.permissions, { actions: 'write', contents: 'read' });
  assert.deepEqual(job.needs, ['auto-release', 'manual-release']);
  assert.match(job.if, /github\.ref == 'refs\/heads\/main'/u);
  assert.ok(workflow.jobs['pipeline-status'].needs.includes('dispatch-published-source-checks'));
});

test('a tag moved off the published SHA prevents dispatch', async () => {
  const { calls, result } = await dispatch('a'.repeat(40));
  await assert.rejects(result, /release tag does not resolve to the published source/u);
  assert.equal(calls.length, 0);
});

test('the dispatched check verifies its tag and SHA before running source checks', () => {
  const checks = workflow.jobs['fast-pr-lint'].steps;
  assert.equal(checks[0].uses, 'actions/checkout@v7');
  const verify = checks[1];
  assert.equal(verify.if, "inputs.published-source-sha != ''");
  for (const [ref, head, expected] of [
    [`refs/tags/${tag}`, sha, 0],
    [`refs/tags/${tag}`, 'a'.repeat(40), 1],
    ['refs/heads/main', sha, 1],
  ]) {
    const result = spawnSync('bash', ['-e', '-c', verify.run], {
      encoding: 'utf8', env: { ...process.env, GITHUB_REF: ref, GITHUB_SHA: head, PUBLISHED_SOURCE_SHA: sha },
    });
    assert.equal(result.status, expected, result.stdout + result.stderr);
  }
});

test('published-source check cannot pass if its fast or native job was skipped', () => {
  const summary = workflow.jobs['pipeline-status'].steps.at(-1);
  assert.equal(summary.env.PUBLISHED_SOURCE_SHA, '${{ inputs.published-source-sha }}');
  for (const native of ['success', 'skipped']) {
    const result = spawnSync('bash', ['scripts/check-pipeline-status.sh'], {
      encoding: 'utf8', env: {
        ...process.env, PUBLISHED_SOURCE_SHA: sha, IS_MAIN: 'false',
        NEEDS_JSON: JSON.stringify({ 'fast-pr-lint': { result: 'success' }, 'native-type-check': { result: native } }),
      },
    });
    assert.equal(result.status, native === 'success' ? 0 : 1, result.stdout + result.stderr);
  }
});

test('a published version tag selects the focused checks without production jobs', () => {
  const { jobs } = workflow;
  const publishedSourceSha = sha;
  const enabled = job => evaluate(jobs[job].if, 'workflow_dispatch', `refs/tags/${tag}`, {}, {
    results: { 'fast-pr-lint': 'success', 'detect-changes': 'skipped' },
    outputs: { 'tested-sha': publishedSourceSha }, publishedSourceSha, headSha: publishedSourceSha,
  });
  assert.equal(enabled('fast-pr-lint'), true);
  assert.equal(enabled('native-type-check'), true);
  for (const job of [
    'release-preflight', 'auto-release', 'manual-release', 'build', 'build-artifacts',
    'docker-build', 'docker-slim', 'deploy-pages', 'native-container-images',
    'dispatch-published-source-checks', 'self-authored-after-publication',
  ]) {
    assert.equal(enabled(job), false, job);
  }
  assert.equal(evaluate(jobs['release-preflight'].if, 'push', 'refs/heads/main'), true);
  assert.equal(evaluate(jobs['release-preflight'].if, 'workflow_dispatch', 'refs/heads/main', {}, {
    publishedSourceSha, releaseMode: 'instant',
  }), true, 'a mistaken source SHA input cannot bypass main release preflight');
});
for (const [label, needs, expectedStatus] of [
  ['successful and skipped dependencies', {lint: {result: 'success'}, test: {result: 'skipped'}}, 0],
  ['a failed dependency', {lint: {result: 'failure'}}, 1],
  ['a cancelled dependency', {'native-type-check': {result: 'cancelled'}}, 1],
  ['an empty dependency map', {}, 1],
  ['a missing dependency result', {lint: {}}, 1],
  ['a null dependency record', {lint: null}, 1],
  ['an unknown dependency result', {lint: {result: 'timed_out'}}, 1],
  ['a malformed dependency result', {lint: {result: []}}, 1],
  ['a dependency array', [{result: 'success'}], 1],
  ['a non-object dependency map', true, 1],
  ['a null dependency map', null, 1],
  ['a mixed valid and unknown dependency map', {lint: {result: 'success'}, test: {result: 'unknown'}}, 1],
]) {
  test('pipeline status reports ' + label + ' on every branch', {timeout: 15000}, () => {
    for (const isMain of ['true', 'false']) {
      const result = spawnSync('bash', ['scripts/check-pipeline-status.sh'], {encoding: 'utf8', timeout: 5000,
        env: {...process.env, NEEDS_JSON: JSON.stringify(needs), IS_MAIN: isMain}});
      assert.equal(result.signal, null, result.stderr);
      assert.equal(result.status, expectedStatus, `IS_MAIN=${isMain}: ${result.stdout}${result.stderr}`);
      if (expectedStatus) assert.doesNotMatch(result.stdout, /All required jobs succeeded/u);
    }
  });
}
for (const [label, raw] of [
  ['invalid JSON', '{'],
  ['multiple JSON documents', '{"lint":{"result":"success"}}\n{"test":{"result":"success"}}'],
]) {
  test('pipeline status refuses ' + label, {timeout: 15000}, () => {
    for (const isMain of ['true', 'false']) {
      const result = spawnSync('bash', ['scripts/check-pipeline-status.sh'], {encoding: 'utf8', timeout: 5000,
        env: {...process.env, NEEDS_JSON: raw, IS_MAIN: isMain}});
      assert.equal(result.signal, null, result.stderr);
      assert.notEqual(result.status, 0, result.stdout + result.stderr);
      assert.doesNotMatch(result.stdout, /All required jobs succeeded/u);
    }
  });
}
