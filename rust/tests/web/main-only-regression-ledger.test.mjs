// Issue #1191 acceptance: "a recorded production-only regression fails in its
// narrow pre-merge check". data/meta/main-only-regressions.lino lists every
// failure main recorded after a green pull request. This test keeps that list
// honest: each check exists, runs before merge, and still carries its replay.

import test from 'node:test';
import assert from 'node:assert/strict';
import YAML from 'yaml';
import { admission } from '../../../scripts/ci-pull-request-admission.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const read = relative => readFileSync(join(ROOT, relative), 'utf8');
const KINDS = new Set(['javascript-twin', 'workflow-policy', 'focused-native']);
const FIELDS = new Set(['introduced-by', 'failed', 'workflow', 'check', 'marker']);

/**
 * The ledger as flat entries: `main-run <id>` holds kind groups, a kind holds
 * `regression <id>` blocks, and each field of a block appears at most once.
 */
function parseLedger(text) {
  const entries = [];
  let run = null;
  let kind = null;
  text.split('\n').forEach((line, index) => {
    if (line.trim() === '' || line.startsWith('#')) return;
    const fail = why => { throw new Error(`line ${index + 1}: ${why} ${JSON.stringify(line)}`); };
    let match;
    if ((match = /^main-run (\d+)$/u.exec(line))) {
      [run, kind] = [match[1], null];
    } else if ((match = /^ {2}([a-z-]+)$/u.exec(line))) {
      if (run === null || !KINDS.has(match[1])) fail('unknown kind');
      kind = match[1];
    } else if ((match = /^ {4}regression ([a-z0-9-]+)$/u.exec(line))) {
      if (kind === null) fail('regression outside a kind');
      entries.push({ id: match[1], 'main-run': run, kind });
    } else if ((match = /^ {6}([a-z-]+) (.+)$/u.exec(line)) && FIELDS.has(match[1]) && entries.length > 0) {
      const entry = entries.at(-1);
      if (match[1] in entry) fail(`${entry.id} repeats ${match[1]}`);
      entry[match[1]] = match[2].startsWith('"') ? JSON.parse(match[2]) : match[2];
    } else {
      fail('unreadable');
    }
  });
  return entries;
}

const ledger = parseLedger(read('data/meta/main-only-regressions.lino'));
const inventory = new Set(JSON.parse(read('data/benchmarks/fast-pull-request-javascript-tests.json')).files);

test('every recorded regression is complete and unique', () => {
  assert.ok(ledger.length >= 10, `the ledger keeps the recorded failures (found ${ledger.length})`);
  assert.equal(new Set(ledger.map(entry => entry.id)).size, ledger.length);
  for (const entry of ledger) {
    assert.match(entry['main-run'] ?? '', /^\d{11}$/u, `${entry.id}: a GitHub Actions run id`);
    for (const field of ['introduced-by', 'failed', 'check', 'marker']) assert.ok(entry[field], `${entry.id}: ${field}`);
    assert.ok(KINDS.has(entry.kind), `${entry.id}: kind ${entry.kind}`);
    if (entry.kind === 'focused-native') assert.ok(entry.workflow, `${entry.id}: workflow`);
    if (entry.kind === 'javascript-twin') assert.equal(entry.workflow, undefined, `${entry.id}: workflow`);
  }
});

test('each check exists, runs before merge and still carries the replay', () => {
  const nativeJob = YAML.parse(read('.github/workflows/release.yml')).jobs['native-type-check'];
  for (const entry of ledger) {
    assert.ok(existsSync(join(ROOT, entry.check)), `${entry.id}: ${entry.check} exists`);
    assert.ok(inventory.has(entry.check), `${entry.id}: ${entry.check} runs in the fast pull-request inventory`);
    assert.ok(read(entry.check).includes(entry.marker), `${entry.id}: ${entry.check} still carries ${JSON.stringify(entry.marker)}`);
    if (entry.workflow !== undefined) {
      assert.ok(existsSync(join(ROOT, entry.workflow)), `${entry.id}: ${entry.workflow} exists`);
      if (entry.kind === 'workflow-policy') {
        assert.ok(read(entry.check).includes(entry.workflow), `${entry.id}: replay is bound to ${entry.workflow}`);
        continue;
      }
      // release.yml calls the reusable native check on pull requests (and only off main).
      assert.equal(nativeJob.uses, `./${entry.workflow}`, `${entry.id}: release.yml calls ${entry.workflow}`);
      assert.ok(nativeJob.needs.includes('fast-pr-lint'));
      for (const condition of ["!cancelled()", "needs.fast-pr-lint.result == 'success'",
        "needs.fast-pr-lint.outputs.tested-sha == github.sha", "github.event_name == 'pull_request'",
        "github.ref != 'refs/heads/main'"]) assert.ok(nativeJob.if.includes(condition), condition);
    }
  }
});

test('both main runs of the issue are covered, each by every failure it reported', () => {
  const byRun = run => ledger.filter(entry => entry['main-run'] === run).map(entry => entry.id).sort();
  assert.deepEqual(byRun('43710854562'), ['rust-source-e0308', 'tests-as-documentation-loose-only']);
  assert.deepEqual(byRun('43730270231'), [
    'clippy-manual-contains', 'inline-tests-work-item-leads', 'issue-698-planner-expectation',
    'module-map-standing-scope', 'top-level-examples', 'work-item-read-normalized-payload',
  ]);
});

test('the parser refuses an unknown field or kind and a repeated field', () => {
  const block = body => `main-run 1\n  javascript-twin\n    regression a\n${body}`;
  assert.throws(() => parseLedger(block('      colour "red"\n')), /unreadable/u);
  assert.throws(() => parseLedger(block('      check x\n      check y\n')), /repeats check/u);
  assert.throws(() => parseLedger('main-run 1\n  native\n'), /unknown kind/u);
  assert.deepEqual(parseLedger(`# c\n${block('      check x\n      marker "m n"\n')}`),
    [{ id: 'a', 'main-run': '1', kind: 'javascript-twin', check: 'x', marker: 'm n' }]);
});

test('released Codex publication exercises a confirmed command and keeps the timeout evidence', () => {
  const fixture = read('experiments/issue_859_codex_e2e/run.sh');
  const driver = read('experiments/issue_859_codex_e2e/report-publication.mjs');
  assert.match(fixture, /app-server --listen stdio:\/\//u);
  assert.match(fixture, /install -m 755 .*fake-gh\.sh" "\$report_bin\/gh"/u);
  assert.match(fixture, /PATH="\$report_bin:\$PATH" FORMAL_AI_TEST_ISSUE_BODY="\$issue_body"/u);
  assert.match(driver, /approvalPolicy: 'on-request'/u);
  assert.match(driver, /item\/commandExecution\/requestApproval/u);
  assert.match(driver, /assert\.ok\(approved,/u);
  const action = YAML.parse(read('.github/actions/verify-released-clients/action.yml'));
  const smoke = action.runs.steps.find(step => step.name === 'Verify greetings and report receipts');
  const upload = action.runs.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
  const budget = Number(smoke.run.match(/run-with-budget-warning\.sh (\d+)/u)?.[1]);
  assert.ok(budget > 0);
  assert.match(upload.if, /always\(\)/u);
  for (const job of ['auto_verify-package', 'manual_verify-package']) {
    const call = YAML.parse(read('.github/workflows/release-staged.yml')).jobs[job].steps.find(step =>
      step.uses === './_protocol/.github/actions/verify-released-clients');
    assert.ok(call['timeout-minutes'] * 60 - budget >= 105, `${job} needs setup, cleanup and upload time`);
  }
});

test('main run 46354352645 replays affected native contracts before merge', () => {
  for (const [family, files] of [
    ['integration/interface_contracts', ['issue_412_oracle_languages', 'issue_746_hosted_tools', 'issue_819_report_flow']],
    ['unit/coding_contracts', ['coding_discovery/fragment_catalog', 'coding_discovery/structural_composition']],
    ['unit/operational_contracts', ['issue_819_followup', 'agentic-coding/work_item_report_outcome']],
  ]) {
    const [directory] = family.split('/');
    const target = read(`rust/tests/${family}.rs`);
    for (const file of files) {
      const path = `rust/tests/${directory}/${file}.rs`;
      assert.ok(target.includes(`mod ${file.split('/').at(-1)};`), path);
      assert.equal(admission([path])['native-type-check'], true, path);
    }
  }
  assert.equal(admission(['data/benchmarks/fixtures/work-item-1560/job-122104863176.txt'])['native-type-check'], true);
});

test('main run 47291058760 replays routing and CLI contracts before merge', () => {
  for (const [family, modules] of [
    ['unit/coding_contracts', ['issue_1177_code_task_handlers', 'issue_1175_routing', 'formal_ai', 'software_project']],
    ['unit/reasoning_contracts', ['issue_1175_routing_probes', 'project_lookups', 'response_language_followup', 'capabilities']],
    ['unit/operational_contracts', ['issue_714_agentic_mode', 'issue_1668_procedure_scope', 'issue_1175_claim_routing']],
    ['integration/interface_contracts', ['issue_703_orchestration']],
  ]) {
    const path = `rust/tests/${family}.rs`;
    const target = read(path);
    for (const module of modules) assert.ok(target.includes(`mod ${module};`), `${path}: ${module}`);
    assert.equal(admission([path])['native-type-check'], true, path);
  }
});

test('main run 47509387903 replays the native response contracts before merge', () => {
  for (const [family, modules] of [
    ['unit/operational_contracts', ['issue_701_dreaming_amendment_class']],
    ['integration/interface_contracts', ['issue_1138_concept_lookup_http', 'issue_671_aider_system_echo', 'openai_chat_streaming']],
  ]) {
    const path = `rust/tests/${family}.rs`;
    for (const module of modules) assert.ok(read(path).includes(`mod ${module};`), `${path}: ${module}`);
    assert.equal(admission([path])['native-type-check'], true, path);
  }
  const matrix = read('experiments/agentic_cli_matrix/run_leg.sh');
  assert.doesNotMatch(matrix, /\[\s*"\$CLIENT"\s*=?=\s+opencode\b/);
  assert.match(matrix, /matrix_client_field "\$CLIENT" verification\.interactive_debug_env/);
});

test('server parity cannot suppress unrelated source-operation evidence', () => {
  const workflow = YAML.parse(read('.github/workflows/layered-ci.yml'));
  const job = Object.values(workflow.jobs).find(({steps}) => steps?.some(step => step.id === 'parity-binary'));
  const source = job.steps.findIndex(step => step.id === 'source-operations');
  const upload = job.steps.findIndex(step => step.with?.name === 'native-source-operations-evidence');
  const parity = job.steps.findIndex(step => step.run?.includes('check-server-parity.mjs'));
  assert.ok(source >= 0 && source < upload && upload < parity);
  assert.match(job.steps[upload].if, /steps\.source-operations\.outcome == 'failure'/);
  assert.equal(job.steps[upload].with['if-no-files-found'], 'error');
  assert.match(job.steps[parity].if, /steps\.parity-binary\.outcome == 'success'/);
});

test('fixture-backed task ladders avoid live retrieval and retain timeout evidence', () => {
  const workflow = YAML.parse(read('.github/workflows/task-ladder.yml'));
  const steps = Object.values(workflow.jobs).find(({steps}) => steps?.some(step => step.run?.includes('run_ladder.sh'))).steps;
  const ladder = steps.find(step => step.run?.includes('run_ladder.sh'));
  const upload = steps.find(step => step.with?.path?.includes('ladder-server.log'));
  assert.match(ladder.run, /run-with-budget-warning\.sh 660/);
  assert.ok(upload.if.includes(`steps.${ladder.id}.outcome == 'failure'`));
  const harness = read('experiments/issue_840_task_ladder/run_ladder.sh');
  assert.match(harness, /if \[ "\$FIXTURES" != none \]; then\n\s+server_environment=\(FORMAL_AI_OFFLINE=1 FORMAL_AI_NETWORK=denied\)/);
});

test('the task ladder preserves the ratchet exit status through the budget wrapper and tee', (t) => {
  const workflow = YAML.parse(read('.github/workflows/task-ladder.yml'));
  const step = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).find(step => step.id === 'ladder');
  assert.ok(step);
  const directory = mkdtempSync(join(tmpdir(), 'formal-ai-ladder-exit-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const failingLadder = join(directory, 'ladder.sh');
  const log = join(directory, 'ladder.log');
  writeFileSync(failingLadder, "printf 'ratchet failed\\n' >&2\nexit 23\n");
  const script = step.run
    .replace('experiments/issue_840_task_ladder/run_ladder.sh', '"$1"')
    .replace('${{ runner.temp }}/ladder.log', '$2');
  const result = spawnSync('bash', ['-c', script, 'task-ladder', failingLadder, log], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 23, result.stderr);
  assert.match(readFileSync(log, 'utf8'), /^ratchet failed$/mu);
});
