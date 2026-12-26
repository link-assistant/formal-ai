// Replay the native specification's observed dispatch case without compiling Rust.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {Script} from 'node:vm';
import YAML from 'yaml';
const workflow = YAML.parse(readFileSync('.github/workflows/external-benchmarks.yml', 'utf8'));
const {jobs} = workflow;
const main = 'refs/heads/main';
const automation = 'refs/heads/automation/external-benchmark-ledger';
const ledger = 'data/benchmarks/external-results.lino';
const frontier = 'data/meta/learning-frontier-upstream-benchmarks-part2.lino';
function selected(id, event, ref, shard_size, options = {}, measurement = {}) {
  const expression = jobs[id].if.trim().replace(/^\$\{\{\s*|\s*\}\}$/gu, '')
    .replace(/\.(ledger-pull-request|external-benchmarks)\b/gu, (_, key) => `[${JSON.stringify(key)}]`);
  return Boolean(new Script(expression).runInNewContext({
    github: {event_name: event, ref}, inputs: {shard_size, ...options}, needs: {'external-benchmarks': measurement},
  }, {timeout: 100}));
}
test('single and sharded benchmark dispatches are exclusive and main-only', () => {
  for (const size of [0,32]) {
    assert.equal(selected('external-benchmarks','workflow_dispatch','refs/heads/main',size),size===0);
    assert.equal(selected('shard-plan','workflow_dispatch','refs/heads/main',size),size!==0);
    for (const [event,ref] of [['pull_request','refs/pull/1/merge'],['workflow_dispatch','refs/heads/feature']]) {
      assert.equal(selected('external-benchmarks',event,ref,size),false);
      assert.equal(selected('shard-plan',event,ref,size),false);
    }
  }
  assert.equal(selected('external-benchmarks','schedule','refs/heads/main',0),true);
  assert.equal(selected('shard-plan','schedule','refs/heads/main',0),false);
});

test('main ratchet and suite measurement keep every run and retry independent', () => {
  const groups = new Set();
  for (const id of ['ratchet', 'external-benchmarks']) {
    const concurrency = jobs[id].concurrency;
    assert.ok(concurrency, `${id} needs its own concurrency group`);
    assert.match(concurrency.group, /\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}-[a-z-]+-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/u);
    assert.equal(concurrency['cancel-in-progress'], false);
    groups.add(concurrency.group);
  }
  assert.equal(groups.size, 2);
});

test('both upstream runners read fragment seeds from their current checkout', () => {
  for (const [id, name] of [
    ['external-benchmarks', 'Run the bounded upstream slice'],
    ['upstream-shard', 'Run the window'],
  ]) {
    const {steps} = jobs[id];
    const checkout = steps.findIndex(step => step.uses?.startsWith('actions/checkout@'));
    const binary = steps.findIndex(step => step.uses === './.github/actions/formal-ai-binary');
    const measurement = steps.findIndex(step => step.name === name);
    assert.ok(checkout >= 0 && checkout < binary && binary < measurement, id);
    assert.equal(steps[measurement].env.FORMAL_AI_DATA_DIR, '${{ github.workspace }}/data/seed', id);
  }
});

test('a failed upstream suite leaves the next suite a fresh bounded source cache', t => {
  const directory = mkdtempSync(join(tmpdir(), 'external-suite-cache-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const executable = join(directory, 'rust/target/release/formal-ai');
  mkdirSync(dirname(executable), {recursive: true});
  mkdirSync(join(directory, 'scripts'));
  const capture = join(directory, 'suites');
  writeFileSync(executable, `#!/usr/bin/env bash
set -euo pipefail
suite="$4"
test -d "$FORMAL_AI_SOURCE_CACHE_DIR"
test -z "$(ls -A "$FORMAL_AI_SOURCE_CACHE_DIR")"
touch "$FORMAL_AI_SOURCE_CACHE_DIR/used"
printf '%s %s\n' "$suite" "$FORMAL_AI_SOURCE_CACHE_DIR" >> "$SUITE_CAPTURE"
echo "suite=$suite"
[[ "$suite" != humaneval ]]
`, {mode: 0o755});
  writeFileSync(join(directory, 'scripts/install-swebench-parquet-reader.sh'), 'exit 0\n');
  const step = jobs['external-benchmarks'].steps.find(step => step.name === 'Run the bounded upstream slice');
  const result = spawnSync('bash', ['-c', step.run], {cwd: directory, encoding: 'utf8', env: {
    ...process.env, RUNNER_TEMP: directory, GITHUB_STEP_SUMMARY: join(directory, 'summary'),
    BENCHMARK_SUITE: 'all', BENCHMARK_SLICE: '1', SWE_BENCH_SLICE: '1', SUITE_CAPTURE: capture,
  }});
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /^failed suites: humaneval$/mu);
  const lines = readFileSync(capture, 'utf8').trim().split('\n');
  assert.deepEqual(lines.map(line => line.split(' ')[0]), [
    'humaneval', 'mbpp', 'gsm8k', 'math', 'object_counting', 'coedit', 'egg_math', 'editeval',
    'ascent_transitive_closure', 'swebench_lite',
  ]);
  assert.equal(new Set(lines.map(line => line.split(' ')[1])).size, lines.length);
  assert.ok(readdirSync(directory).every(name => !name.startsWith('external-benchmark-sources.')));
});

test('both upstream runners can retain an opt-in MBPP trace when the benchmark fails', t => {
  const directory = mkdtempSync(join(tmpdir(), 'external-mbpp-trace-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  const executable = join(directory, 'rust/target/release/formal-ai');
  mkdirSync(dirname(executable), {recursive: true});
  writeFileSync(executable, `#!/usr/bin/env bash
test "$1 $2 $3" = 'benchmark run --suite' || exit 99
test -d "$FORMAL_AI_BENCHMARK_SCRATCH" && test "$FORMAL_AI_BENCHMARK_SCRATCH" = "$FORMAL_AI_SOURCE_CACHE_DIR" || exit 98
echo "suite=$4"
printf 'solver trace=%s level=%s\\n' "$FORMAL_AI_TRACE_REQUESTS" "$FORMAL_AI_LOG_LEVEL" >&2
exit "$BENCHMARK_STATUS"
`, {mode: 0o755});
  const dispatch = workflow.on.workflow_dispatch.inputs.mbpp_trace;
  for (const [id, name, uploadName, file, pattern = file] of [
    ['external-benchmarks', 'Run the bounded upstream slice', 'Upload run log', 'external-benchmarks.log'],
    ['upstream-shard', 'Run the window', 'Upload shard log', 'shard-4.log', 'shard-*.log'],
  ]) {
    const {steps} = jobs[id];
    const step = steps.find(step => step.name === name);
    for (const [suite, enable, status, expected] of [
      ['mbpp', dispatch?.default, 0, 'solver trace= level='],
      ['mbpp', undefined, 0, 'solver trace= level='],
      ['mbpp', true, 1, 'solver trace=1 level=trace'],
      ['humaneval', true, 0, 'solver trace= level='],
    ]) {
      const result = spawnSync('bash', ['-c', step.run], {cwd: directory, encoding: 'utf8', env: {
        ...process.env, RUNNER_TEMP: directory, GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        BENCHMARK_SUITE: suite, BENCHMARK_SLICE: '1', SUITE: suite, OFFSET: '4', WINDOW: '1',
        MBPP_TRACE: step.env.MBPP_TRACE === '${{ inputs.mbpp_trace }}' ? String(enable ?? '') : '',
        FORMAL_AI_TRACE_REQUESTS: '', FORMAL_AI_LOG_LEVEL: '', BENCHMARK_STATUS: String(status),
      }});
      assert.equal(result.status, status, `${id}/${suite}: ${result.stderr}`);
      const transcript = readFileSync(join(directory, 'ci-logs', file), 'utf8');
      assert.ok(transcript.split('\n').includes(expected), `${id}/${suite}: ${transcript}`);
    }
    const upload = steps.find(step => step.name === uploadName);
    assert.equal(upload.if, 'always()');
    assert.ok(upload.with.path.split('\n').includes(`ci-logs/${pattern}`), id);
  }
  assert.equal(dispatch.type, 'boolean');
  assert.equal(dispatch.default, false);
});

test('SWE-bench repository evidence is opt-in and stays separate from the shard totals', () => {
  assert.equal(workflow.on.workflow_dispatch.inputs.repository_trace.default, false);
  for (const [id, acceptsAll] of [['external-benchmarks', true], ['upstream-shard', false]]) {
    const upload = jobs[id].steps.find(step => step.name === 'Upload repository protocol traces');
    const condition = new Script(upload.if);
    const enabled = (suite, repository_trace) => Boolean(condition.runInNewContext({
      always: () => true, inputs: {suite, repository_trace},
    }));
    assert.equal(enabled('swebench_lite', false), false);
    assert.equal(enabled('swebench_lite', true), true);
    assert.equal(enabled('mbpp', true), false);
    assert.equal(enabled('all', true), acceptsAll);
    assert.equal(upload.with.path, 'target/formal-ai-benchmarks/run/swebench_lite/repository-evidence/*/repository-protocol.lino');
    assert.match(upload.with.name, /^external-benchmark-repository-traces/u);
  }
  const shardTotal = jobs['shard-total'].steps.find(step => step.with?.pattern);
  assert.equal(shardTotal.with.pattern, 'external-benchmarks-shard-*');
});

test('pull requests and explicit comparisons run only the read-only ledger check', () => {
  assert.equal(selected('ledger-ratchet', 'pull_request', 'refs/pull/1/merge', 0), true);
  assert.equal(selected('ledger-ratchet', 'workflow_dispatch', automation, 32, {'ledger-pull-request': '1'}), true);
  assert.equal(selected('ledger-ratchet', 'workflow_dispatch', automation, 0), false);
  for (const id of ['ratchet', 'external-benchmarks', 'shard-plan']) {
    for (const size of [0, 32]) {
      assert.equal(selected(id, 'workflow_dispatch', main, size, {'ledger-pull-request': '1', commit: true}), false);
    }
  }
  for (const id of ['ledger-ratchet', 'external-benchmarks']) {
    assert.equal(jobs[id].permissions.contents, 'read');
    assert.equal(jobs[id].steps[0].with['persist-credentials'], false);
  }
});

test('changed ledgers use a released CLI on pull requests and reserve production builds for main', () => {
  const {steps} = jobs['ledger-ratchet'];
  const binaryAction = './.github/actions/formal-ai-binary';
  assert.ok(jobs.ratchet.steps.some(step => step.uses === binaryAction));
  assert.ok(steps.every(step => step.uses !== binaryAction));
  assert.equal(steps[0].with['sparse-checkout-cone-mode'], false);
  assert.equal(steps[0].with['sparse-checkout'], '/' + ledger);
  assert.equal(selected('ratchet', 'pull_request', 'refs/pull/1/merge', 0), false);
  assert.equal(selected('ratchet', 'pull_request_target', main, 0), false);
  assert.equal(selected('ratchet', 'workflow_dispatch', automation, 0), false);
  assert.equal(selected('ratchet', 'workflow_dispatch', main, 0), true);
  assert.equal(selected('ratchet', 'schedule', main, 0), true);
  const released = steps.find(step => step.name === 'Verify the proposed ledger with the released CLI');
  assert.equal(released.if, "steps.ledger.outputs.verify == 'true'");
  assert.match(released.env.RATCHET_RELEASE, /^v\d+\.\d+\.\d+$/u);
  assert.match(released.env.RATCHET_SHA256, /^[0-9a-f]{64}$/u);
});

test('only a successful proposal on main can open a scoped ledger pull request', () => {
  const proposed = {result: 'success', outputs: {proposed: 'true'}};
  assert.equal(selected('publish-ledger', 'schedule', main, 0, {}, proposed), true);
  assert.equal(selected('publish-ledger', 'schedule', automation, 0, {}, proposed), false);
  for (const result of ['failure', 'cancelled', 'skipped']) {
    assert.equal(selected('publish-ledger', 'schedule', main, 0, {}, {...proposed, result}), false);
  }
  assert.equal(selected('publish-ledger', 'schedule', main, 0, {}, {result: 'success', outputs: {}}), false);
  const {steps, permissions} = jobs['publish-ledger'];
  assert.deepEqual(permissions, {contents: 'write', 'pull-requests': 'write', actions: 'write'});
  assert.equal(steps[0].with['persist-credentials'], false);
  const scope = steps.findIndex(step => step.name === 'Verify the exact proposal scope');
  const credential = steps.findIndex(step => step.uses === './.github/actions/automation-token');
  const create = steps.findIndex(step => step.uses?.startsWith('peter-evans/create-pull-request@'));
  assert.ok(scope > 0 && scope < credential && credential < create);
  assert.equal(steps[create].with.base, 'main');
  assert.equal(steps[create].with.branch, 'automation/external-benchmark-ledger');
  assert.equal(steps[create].with.token, '${{ steps.automation.outputs.token }}');
  assert.match(steps[create + 1].if, /outputs.layer == 'default'/u);
  assert.match(steps[create + 1].run, /ledger-pull-request=\$PULL_REQUEST/u);
  assert.equal(steps[create + 2].uses, './.github/actions/dispatch-checks');
  assert.ok(steps.every(step => !/\bgit push\b/u.test(step.run ?? '')));
});

function git(directory, ...args) {
  const result = spawnSync('git', args, {cwd: directory, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function repository(t) {
  const directory = mkdtempSync(join(tmpdir(), 'external-ledger-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  git(directory, 'init', '--quiet', '--initial-branch=main');
  git(directory, 'config', 'core.hooksPath', '/dev/null');
  git(directory, 'config', 'user.name', 'External benchmark fixture');
  git(directory, 'config', 'user.email', 'fixture@example.test');
  const write = (path, data) => {
    mkdirSync(dirname(join(directory, path)), {recursive: true});
    writeFileSync(join(directory, path), data);
  };
  write(ledger, 'original ledger\n');
  git(directory, 'add', '--', ledger);
  git(directory, 'commit', '--quiet', '-m', 'Original ledger');
  return {directory, write};
}

function runStep(job, name, directory, env) {
  const step = jobs[job].steps.find(step => step.name === name);
  assert.ok(step, name);
  return spawnSync('bash', ['-c', step.run], {
    cwd: directory, encoding: 'utf8', env: {...process.env, ...env},
  });
}

test('the ledger check uses the exact base and refuses a dispatch for a different PR head', t => {
  const {directory, write} = repository(t);
  const base = git(directory, 'rev-parse', 'HEAD').trim();
  const output = join(directory, 'output'), summary = join(directory, 'summary');
  const run = env => runStep('ledger-ratchet', 'Select the ledger and its exact base', directory, {
    BASE: base, PULL_REQUEST: '', GITHUB_EVENT_NAME: 'pull_request', GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary, ...env,
  });
  assert.equal(run().status, 0);
  assert.match(readFileSync(summary, 'utf8'), /ledger unchanged/u);
  assert.throws(() => readFileSync(output), {code: 'ENOENT'});
  assert.notEqual(run({BASE: ''}).status, 0);
  write(ledger, 'different ledger\n');
  git(directory, 'commit', '--quiet', '-am', 'Ledger proposal');
  const head = git(directory, 'rev-parse', 'HEAD').trim();
  const changed = run();
  assert.equal(changed.status, 0, changed.stderr);
  assert.equal(readFileSync(output, 'utf8'), `verify=true\nbase=${base}\n`);

  git(directory, 'remote', 'add', 'origin', directory);
  write('bin/gh', '#!/bin/bash\nprintf "%s\\n" "$FIXTURE_PR"\n');
  assert.equal(spawnSync('chmod', ['+x', join(directory, 'bin/gh')]).status, 0);
  const dispatch = (headRefOid, isCrossRepository, state = 'OPEN') => run({
    BASE: '', PULL_REQUEST: '1', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: head,
    GITHUB_REPOSITORY: 'fixture/repo', PATH: `${join(directory, 'bin')}:${process.env.PATH}`,
    FIXTURE_PR: JSON.stringify({headRefOid, baseRefOid: base, isCrossRepository, state}),
  });
  assert.notEqual(dispatch(base, false).status, 0);
  assert.notEqual(dispatch(head, true).status, 0);
  assert.notEqual(dispatch(head, false, 'CLOSED').status, 0);
  const exact = dispatch(head, false);
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(readFileSync(output, 'utf8'), `verify=true\nbase=${base}\n`.repeat(2));
});

test('the released checker verifies the download before invoking the CLI with the exact base', t => {
  const {directory, write} = repository(t);
  const base = git(directory, 'rev-parse', 'HEAD').trim();
  const archive = join(directory, 'fixture.tar.gz');
  const receipt = join(directory, 'invocation');
  const packageDirectory = 'formal-ai-cli-x86_64-unknown-linux-musl';
  write(`${packageDirectory}/formal-ai`, `#!/bin/bash
[[ ! -v GH_TOKEN ]] || exit 2
printf '%s\\n' "$@" > "$FIXTURE_RECEIPT"
echo '::warning::object_counting: stale plateau'
if [[ "$FIXTURE_STATUS" == 0 ]]; then
  echo 'external benchmark ratchet holds'
else
  echo 'ledger ratchet violated' >&2
fi
exit "$FIXTURE_STATUS"
`);
  assert.equal(spawnSync('tar', ['-czf', archive, '-C', directory, packageDirectory]).status, 0);
  write('bin/gh', '#!/bin/bash\nset -euo pipefail\n[[ "$*" == "release download v1.2.3 --repo link-assistant/formal-ai --pattern formal-ai-cli-x86_64-unknown-linux-musl.tar.gz --dir "* ]]\ncp -- "$FIXTURE_ARCHIVE" "$9/$7"\n');
  chmodSync(join(directory, 'bin/gh'), 0o755);
  const run = (checksum, status = 0) => runStep('ledger-ratchet', 'Verify the proposed ledger with the released CLI', directory, {
    BASE: base, RUNNER_TEMP: directory, RATCHET_RELEASE: 'v1.2.3', RATCHET_SHA256: checksum,
    PATH: `${join(directory, 'bin')}:${process.env.PATH}`, FIXTURE_ARCHIVE: archive, FIXTURE_RECEIPT: receipt,
    GH_TOKEN: 'read-only-fixture-token', FIXTURE_STATUS: String(status),
  });
  const rejected = run('0'.repeat(64));
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /computed checksum did NOT match/u);
  assert.throws(() => readFileSync(receipt), {code: 'ENOENT'});
  const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex');
  const accepted = run(checksum);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /^external benchmark ratchet holds$/mu);
  assert.doesNotMatch(accepted.stdout, /::warning::/u);
  assert.equal(readFileSync(receipt, 'utf8'), `benchmark\nratchet\n--base-ref\n${base}\n`);
  const regression = run(checksum, 23);
  assert.equal(regression.status, 23);
  assert.match(regression.stderr, /^ledger ratchet violated$/mu);
});

test('the publisher accepts a ledger and new frontier shard, and rejects all other staged changes', t => {
  const {directory, write} = repository(t);
  const verify = (...paths) => {
    if (paths.length) git(directory, 'add', '-A', '--', ...paths);
    write('ledger-proposal/benchmark-ledger.patch', git(directory, 'diff', '--cached', '--binary'));
    git(directory, 'reset', '--hard', 'HEAD');
    return runStep('publish-ledger', 'Verify the exact proposal scope', directory, {RUNNER_TEMP: directory});
  };
  write(ledger, 'measured ledger\n');
  write(frontier, 'a new frontier shard\n');
  const allowed = verify(ledger, frontier);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.deepEqual(git(directory, 'diff', '--cached', '--name-only').trim().split('\n'), [ledger, frontier]);
  git(directory, 'reset', '--hard', 'HEAD');
  for (const path of ['.github/other.yml', 'data/meta/learning-frontier-upstream-benchmarks-extra.lino']) {
    write(ledger, 'measured ledger\n');
    write(path, 'unrelated change\n');
    const rejected = verify(ledger, path);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stdout, /Unexpected file or file mode/u);
    git(directory, 'reset', '--hard', 'HEAD');
  }
  git(directory, 'update-index', '--chmod=+x', ledger);
  const executable = verify();
  assert.notEqual(executable.status, 0);
  assert.match(executable.stdout, /Unexpected file or file mode/u);
  git(directory, 'reset', '--hard', 'HEAD');
  git(directory, 'rm', '--', ledger);
  const deletion = verify();
  assert.notEqual(deletion.status, 0);
  assert.match(deletion.stdout, /Unexpected file or file mode/u);
});
