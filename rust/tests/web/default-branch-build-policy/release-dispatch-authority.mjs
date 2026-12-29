import assert from 'node:assert/strict';
import YAML from 'yaml';
import { evaluate } from './workflow-expression.mjs';

const grantsWrite = permissions => permissions === 'write-all' || Object.values(permissions ?? {}).includes('write');

export function assertReleaseDispatchAuthority(source) {
  const { on, permissions, jobs } = YAML.parse(source);
  const { mode, release_mode: releaseMode } = on.workflow_dispatch.inputs;
  assert.deepEqual(mode.options, ['checks']);
  assert.equal(releaseMode.default, 'checks');
  assert.deepEqual(new Set(releaseMode.options), new Set(['checks', 'instant', 'changelog-pr']));
  assert.ok(!grantsWrite(permissions), 'release writes must be job-scoped');
  const writers = new Map(Object.entries(jobs).filter(([, job]) => grantsWrite(job.permissions)));
  for (const name of ['release-preflight', 'auto-release', 'manual-release', 'changelog-pr', 'deploy-pages',
    'native-container-images', 'dispatch-published-source-checks', 'self-authored-after-publication']) {
    assert.ok(writers.has(name), `the release authority check must cover ${name}`);
  }

  // Preflight probes open and release temporary upload sessions in report mode.
  // Test its release mode separately from job admission, which excludes the
  // published-source dispatch.
  const preflight = writers.get('release-preflight');
  assert.deepEqual(preflight.permissions, { contents: 'read', packages: 'write' });
  assert.equal(preflight.steps.length, 2);
  const [checkout, probe] = preflight.steps;
  assert.equal(checkout.uses, 'actions/checkout@v7');
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(probe.run, 'bash scripts/preflight-credentials.sh');

  const consumers = ['native-container-images', 'dispatch-published-source-checks', 'self-authored-after-publication'];
  for (const ref of ['refs/heads/main', 'refs/heads/feature', 'refs/tags/v1.2.3', 'refs/tags/other']) {
    for (const choice of releaseMode.options) {
      for (const sha of ['', 'a'.repeat(40)]) {
        const enabled = dispatchWriters(writers, ref, { releaseMode: choice, publishedSourceSha: sha });
        const main = ref === 'refs/heads/main';
        const allowRelease = main && choice !== 'checks';
        for (const [name, selected] of enabled) {
          if (selected && name !== 'release-preflight') {
            assert.ok(allowRelease, `${name} can write on ${ref} with ${choice} selected`);
          }
        }
        const modeExpression = probe.env.PREFLIGHT_MODE;
        const probeMode = modeExpression?.startsWith('${{')
          ? evaluate(modeExpression, 'workflow_dispatch', ref, {}, { releaseMode: choice })
          : modeExpression;
        assert.equal(probeMode, main && choice === 'instant' ? 'release' : 'report');
        assert.equal(enabled.get('release-preflight'), !(ref.startsWith('refs/tags/v') && sha !== ''));
        assert.equal(enabled.get('manual-release'), main && choice === 'instant');
        assert.equal(enabled.get('changelog-pr'), main && choice === 'changelog-pr');
        assert.equal(enabled.get('auto-release'), false);
        for (const consumer of consumers) assert.equal(enabled.get(consumer), main && choice === 'instant', consumer);
      }
    }
  }
  const failed = dispatchWriters(writers, 'refs/heads/main', { releaseMode: 'instant' }, 'manual-release');
  for (const name of consumers) assert.equal(failed.get(name), false, `${name} needs a successful release`);
}

function dispatchWriters(writers, ref, options, failedPublisher) {
  const enabled = new Map();
  const unresolved = new Set();
  function resolve(name) {
    if (!writers.has(name)) return true;
    if (enabled.has(name)) return enabled.get(name);
    assert.ok(!unresolved.has(name), `cyclic release dependencies at ${name}`);
    unresolved.add(name);
    const job = writers.get(name);
    const dependencies = [job.needs ?? []].flat();
    const results = Object.fromEntries(dependencies.map(dependency => {
      if (!resolve(dependency)) return [dependency, 'skipped'];
      return [dependency, dependency === failedPublisher ? 'failure' : 'success'];
    }));
    const selected = Boolean(evaluate(job.if ?? true, 'workflow_dispatch', ref, {}, {
      ...options, results, defaultResult: 'skipped',
    }));
    enabled.set(name, selected);
    unresolved.delete(name);
    return selected;
  }
  for (const name of writers.keys()) resolve(name);
  return enabled;
}
