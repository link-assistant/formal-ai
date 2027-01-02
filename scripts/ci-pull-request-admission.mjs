// Fast, conservative PR admission. Production retains its full Rust classifier.
import assert from 'node:assert/strict';
import {appendFileSync, existsSync, readFileSync, mkdtempSync, openSync, closeSync, readSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {isDocumentationPath} from './lib/documentation-paths.mjs';

export const isDocumentation = isDocumentationPath;
// Issue #1191: PR #1497 passed every PR check, then main failed with E0308 in
// rust/src, because no PR job compiles Rust. Clippy on the library and
// binaries reads rust/ (src, build.rs, manifests, the embedded mirror),
// Cargo reads .cargo/, the toolchain files
// and clippy.toml, and the job runs scripts/ci-clippy-profile.sh. The prefixes
// below are proven NOT to be inputs, so a path outside them (unknown included)
// selects the native check: missing it costs a broken main.
const NON_NATIVE_PREFIXES = ['docs/', 'changelog.d/', 'experiments/', 'dev/', 'examples/', 'analysis/',
  'coverage/', 'js/', 'ts/', 'packages/', 'desktop/', 'vscode/', 'docker/', 'scripts/', 'rust/tests/',
  'rust/examples/', '.formal-ai/', '.githooks/'];
const NON_NATIVE_FILES = new Set(['package.json', 'bun.lock', '.bun-version', 'tsconfig.json', 'Dockerfile',
  'Dockerfile.slim', 'compose.yaml', '.dockerignore', '.gitignore', '.gitattributes', '.gitkeep',
  '.lycheeignore', '.pre-commit-config.yaml', '.secretlintrc.json', 'LICENSE']);
// The focused native lane also executes isolated integration targets and an
// HTTP replay. Changes to their sources or consumed fixtures must run that lane.
const NATIVE_REGRESSION_INPUTS = new Set([
  'scripts/canonical-release-source.mjs',
  'scripts/check-server-parity.mjs',
  'rust/tests/fixtures/server-parity/requests.lino',
  'experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/original-release-workflow.part-1.txt',
  'experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/original-release-workflow.part-2.txt',
  'scripts/native-contract-artifact.mjs',
  'scripts/native-release-source.mjs',
  'scripts/native-release-trust.mjs',
  'scripts/assemble-requirements.rs',
  'scripts/assemble-requirements-tests.rs',
  'scripts/normalize-ordered-lists.rs',
  'scripts/normalize-ordered-lists-tests.rs',
  'scripts/lib/registered-module-paths.rs',
  'scripts/self-hosting-metric.rs',
  'scripts/self-hosting-metric-cli.rs',
  'scripts/self-hosting-ledger.rs',
  'scripts/self-hosting-ledger-rows.rs',
  'scripts/self-hosting-retraction.rs',
  'scripts/self-hosting-attribution.rs',
  'scripts/self-hosting-replay.rs',
  'scripts/self-development-loop.rs',
  'scripts/detect-code-changes.rs',
  'scripts/cargo-package.rs',
  'scripts/check-version-modification.rs',
  'scripts/rust-paths.rs',
  'scripts/bump-version.rs',
  'scripts/check-crate-package-size.rs',
  'scripts/collect-changelog.rs',
  'scripts/create-github-release.rs',
  'scripts/version-and-commit-tests.rs',
  'rust/tests/unit/ci-cd/cargo_package_identity.rs',
  'rust/tests/unit/ci-cd/workspace_manifest_resolution.rs',

  'scripts/check-release-needed.rs',
  'scripts/get-bump-type.rs',
  'scripts/get-version.rs',
  'scripts/publish-crate.rs',
  'scripts/wait-for-crate.rs',
  'scripts/version-and-commit.rs',
  'scripts/github-output.rs',
  'scripts/check-changelog-fragment.rs',
  'scripts/changelog-fragment-file.rs',
  'scripts/changelog-files.rs',
  'scripts/version-changelog.rs',
  'scripts/registry.rs',
  'experiments/issue-1580/release-registry/Cargo.toml',
  'experiments/issue-1580/release-registry/Cargo.lock',
  'experiments/issue-1580/release-registry/cli_regressions.py',
  'scripts/create-changelog-fragment.rs',
  'scripts/ci-native-hive-durations.lino',
  'scripts/ci-native-reasoning-durations.lino',
  'scripts/ci-native-coding-durations.lino',
  'scripts/ci-native-operational-durations.lino',
  'scripts/plan-test-shards.mjs',
  'scripts/lib/ci-speed-durations.mjs',
  'scripts/lib/ci-speed-shards.mjs',
  "experiments/agent_cli_e2e/mock-meaning-mcp.mjs",
  "experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/candidate-output-bindings.json",
  "experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/candidate-release-caller.yml",
  "experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/original-release-workflow.yml",
  "experiments/formal_ai_subagent/evidence/specification-delivery-1188/dormant-staged-release/stage-source-coverage.json",
  "rust/tests/e2e/playwright.pages.config.js",
  "rust/tests/e2e/tests/connectivity.spec.js",
  "rust/tests/e2e/tests/demo.spec.js",
  "rust/tests/e2e/tests/multilingual-chat.spec.js",
  "rust/tests/e2e/tests/multilingual-issue-27.spec.js",
  "rust/tests/e2e/tests/multilingual-memory-settings.spec.js",
  "rust/tests/e2e/tests/multilingual-wikipedia.spec.js",
  "desktop/package-lock.json",
  "desktop/package.json",
  "vscode/package-lock.json",
  "vscode/package.json",
  "rust/tests/unit/ci-cd/staged_release_operations.rs",
  "rust/tests/unit/ci-cd/step_budgets_within_job_clocks/codeql.rs",
  "rust/tests/unit/ci-cd/npm_packaging_policy.rs",
  "docs/case-studies/issue-96/raw-data/link-calculator-lib-excerpt.rs",
  "rust/tests/unit/ci-cd/workflow_fixtures.rs",
  "rust/tests/unit/ci-cd/workflow_release.rs",
  "rust/tests/unit/ci-cd/workflow_release_operations.rs",
  "rust/tests/unit/ci_gates.rs",
  "rust/tests/unit/workflow_contracts.rs",
  "scripts/check-disk-usage-policy.rs",
  "scripts/checked-release-operation-view.mjs",
  "scripts/documentation-policy-dependencies/package-lock.json",
  "scripts/documentation-policy-dependencies/package.json",
  "scripts/generate-staged-release.mjs",
  "scripts/governed-github-command-provider.mjs",
  "scripts/lib/ci-speed-workflows.mjs",
  "scripts/maintained-staged-authority.mjs",
  "scripts/native-staged-release-operation-view.mjs",
  "scripts/refresh-release-specification-witness.mjs",
  "scripts/release-source-freshness.mjs",
  "scripts/run-ci-gates.rs",
  "scripts/staged-caller-authority.mjs",
  'rust/tests/integration/interface_contracts.rs',
  'rust/tests/integration/formal_ai_cli.rs',
  'rust/tests/integration/http_server.rs',
  'rust/tests/integration/pty.rs',
  'rust/tests/support/structured_stderr.rs',
  'rust/tests/integration/with_formal_ai.rs',
  'rust/tests/integration/with_formal_ai/fixture_env.rs',
  'rust/tests/integration/with_formal_ai/issue_1582.rs',
  'rust/tests/integration/with_formal_ai/model_metadata.rs',
  'rust/tests/integration/with_formal_ai/verbosity.rs',
  'rust/tests/integration/with_formal_ai_argv.rs',
  'rust/tests/integration/issue_819_tui_isolation.rs',
  'rust/tests/integration/issue_819_report_flow.rs',
  'rust/tests/integration/issue_746_hosted_tools.rs',
  'rust/tests/integration/issue_412_oracle_languages.rs',
  'rust/tests/integration/issue_1138_family_behaviour.rs',
  'rust/tests/unit/formal_ai/seed_and_memory.rs',
  'rust/tests/unit/seed/issue_699_handler_migration.rs',
  'docs/case-studies/issue-552/raw-data/chatgpt-share-6a3825b9.html',
  'docs/case-studies/issue-781/raw-data/chatgpt-web-capture.json',
  'docs/case-studies/issue-699/agent-cli-evidence/handler-migration-batch-report.lino',
  'rust/tests/standalone/calendar-currency.rs',
  'rust/tests/standalone/openai_forced_functions.rs',
  'rust/tests/standalone/cnl_output.rs',
  'rust/tests/standalone/cnl_parity.rs',
  'rust/tests/unit/meta_executor_parity.rs',
  'rust/tests/unit/specification/synthesis.rs',
  'rust/tests/unit/coding_composition.rs',
  'rust/tests/unit/coding_contracts.rs',
  'rust/tests/unit/coding_discovery/composition.rs',
  'rust/tests/unit/coding_discovery/composition_search.rs',
  'rust/tests/unit/coding_discovery/fragment_catalog.rs',
  'rust/tests/unit/coding_discovery/oeis.rs',
  'rust/tests/unit/coding_discovery/structural_composition.rs',
  'rust/tests/unit/coding_discovery/composition/rejected_ir.rs',
  'rust/tests/unit/specification/unknown_reasoning.rs',
  'rust/tests/unit/data_files.rs',
  'rust/tests/unit/data_files/technical_scalar.rs',
  'rust/tests/unit/scheduling_contracts.rs',
  'rust/tests/unit/operational_contracts.rs',
  'rust/tests/unit/source_cache_budget.rs',
  'rust/tests/unit/issue_819_followup.rs',
  'rust/tests/unit/agentic-coding/work_item_report_outcome.rs',
  'data/benchmarks/fixtures/work-item-1560/job-122104863176.txt',
  'rust/tests/unit/issue_1582_permissions.rs',
  'rust/tests/unit/seed/issue_1085_rule_interpreter.rs',
  'rust/tests/unit/agentic-coding/issue_716_execution_learning.rs',
  'rust/tests/unit/agentic-coding/issue_716_agentic_execution.rs',
  'rust/tests/unit/agentic-coding/issue_1558_reference_resolution.rs',
  'rust/tests/unit/agentic-coding/issue_1562_cited_programs.rs',
  'rust/tests/unit/issue_918_handler_rules_batch.rs',
  'rust/tests/unit/issue_918_handler_rules_batch/algorithm_answers.rs',
  'rust/tests/unit/issue_918_handler_rules_batch/document_answers.rs',
  'rust/tests/integration/issue_461_php_followup.rs',
  'rust/tests/source/source_tests/telegram/reply_parts.rs',
  'rust/tests/unit/ci-cd/job_timeouts_as_failures.rs',
  'rust/tests/unit/reasoning_contracts.rs',
  'rust/tests/unit/issue_896_component_boundaries.rs',
  'docs/case-studies/issue-896/self-hosting-authorship/web-component-boundary-invariant.lino',
  'docs/case-studies/issue-896/self-hosting-authorship/agent-cli.log',
  'docs/case-studies/issue-896/self-hosting-authorship/formal-ai.log',
  'docs/case-studies/issue-896/self-hosting-authorship/decomposition.lino',
  'rust/tests/unit/issue_1157_idempotent_commit.rs',
  'rust/tests/unit/issue_1158_pull_request_steps.rs',
  'rust/tests/unit/issue_1588_intent_spans.rs',
  'data/parity/issue-1588-intent-spans.json',
  'rust/tests/unit/minimal_core_and_seed_metadata.rs',
  'scripts/check-minimal-core-boundary.rs',
  'rust/tests/unit/issue_1160_regular_prompt.rs',
  'rust/tests/unit/hive_delivery_prerequisites.rs',
  'rust/tests/fixtures/hive-mind/offline_delivery.rs',
  'rust/tests/fixtures/hive-mind/fake-gh.cjs',
  'rust/tests/fixtures/hive-mind/formal-ai-prompt.txt',
  'rust/tests/fixtures/hive-mind/regular-prompt.txt',
  'rust/tests/fixtures/hive-mind/restart-uncommitted-main-jar.txt',
  'rust/tests/fixtures/issue-1162/hello-world-kotlin-issue.md',
  'rust/tests/unit/offline_instruction_research.rs',
  'rust/tests/unit/issue_1133_hive_mind_three_runs.rs',
  'rust/tests/unit/issue_1133_hive_mind_three_runs/extended.rs',
  'rust/tests/unit/issue_1066_ladder_capability/tool_workspace.rs',
  'rust/tests/fixtures/atomic-record-append.rs',
  'rust/tests/fixtures/observed-plan-tools.rs',
  'rust/tests/fixtures/commit-cue-masking.rs',
  'rust/tests/fixtures/hive-workflow-original-task.json',
  'rust/tests/unit/specification/reasoning_paths_procedures.rs',
  'rust/tests/unit/solver/issue_1138_self_use_concept_lookup.rs',
  'rust/tests/unit/issue_1138_retrieval_method.rs',
  'rust/tests/unit/issue_498_google_trends.rs',
  'rust/tests/unit/agentic-coding/issue_498_google_trends_catalog.rs',
  'rust/tests/unit/issue_701_learning_adoption.rs',
  'docs/case-studies/issue-701/replay/learning-frontier-google-trends.lino',
  'docs/case-studies/issue-701/replay/learning-adoption-ledger.lino',
  'rust/examples/dump_google_trends_catalog.rs',
  'experiments/issue-1580/stage-source-capture.mjs',
  'docs/case-studies/issue-498/raw-data/google-trends-us-rss.xml',
  'docs/case-studies/issue-498/agent-cli-session-google-trends.json',
  'rust/tests/unit/specification/reasoning_loop.rs',
  'rust/tests/unit/specification/benchmarks.rs',
  'data/benchmarks/LICENSES.md',
  'docs/case-studies/issue-244/raw-data/online-research.md',
  'rust/tests/unit/specification/formalization.rs',
  'rust/tests/unit/specification/pronoun_topic_follow_up.rs',
  'rust/tests/unit/specification/debug_session.rs',
  'rust/tests/unit/specification/event_source_origin.rs',
  'rust/tests/unit/web_requests.rs',
  'rust/tests/unit/web_requests/extended.rs',
  'rust/tests/unit/page_formalization_route.rs',
  'rust/tests/unit/seed/issue_1172_live_fact_answer.rs',
  'rust/tests/unit/issue_1173_fallback_executes_search.rs',
  'rust/tests/unit/docs_requirements/agent_cli_shell.rs',
  'rust/tests/unit/ci-cd/network_download_retry.rs',
  'README.md',
  'docs/desktop/server-api.md',
  'rust/tests/unit/issue_1138_place_timezone.rs',
  'rust/tests/unit/solver/issue_869_meeting_scheduling.rs',
  'rust/tests/unit/specification/spoken_hour_scheduling.rs',
  'rust/tests/unit/capability-routing/issue_1138_self_use_intent_routing.rs',
  'rust/tests/fixtures/issue-1580-calendar-clock.json',
  'rust/tests/unit/issue_706_any_language.rs',
  'rust/tests/fixtures/memory-seed-byte-roundtrips.rs',
  'rust/tests/fixtures/memory-multiline.lino',
  'rust/tests/unit/solver_unknown_reasoning_captured_sources.rs',
  'rust/tests/fixtures/issue-1138-b1/expected-senses.json',
  'rust/tests/fixtures/meta-executor-parity.json',
  'rust/tests/fixtures/meta-executor-status-parity.json',
  'rust/tests/fixtures/meta-executor-cue-parity.json',
  'data/parity/issue-1589-calendar-currency.json',
  'data/parity/issue-1590-forced-functions.json',
  'data/parity/cross-runtime-synthesis.json',
  'rust/tests/web/issue-1590-forced-functions.test.mjs',
  'rust/tests/web/issue-1586-structured-output.test.mjs',
  'rust/tests/web/work-item-evidence.test.mjs',
  'rust/tests/web/issue-1591-embeddings.test.mjs',
  'rust/tests/web/issue-1593-prompt-data.test.mjs',
  'rust/tests/web/issue-1396-native.test.mjs',
  'rust/tests/fixtures/issue-1396/wiki-how-ru.json',
  'rust/tests/web/support/structured-log-fixture.mjs',
  'js/server/structured-log.mjs',
]);
export function nativeCompileInput(path) {
  // The native dynamic-meta replay starts the JavaScript HTTP host and its
  // worker. Retain these discovered module trees and frozen package inputs;
  // a changed host must not silently bypass its native gateway qualification.
  if (['js/server/', 'js/agentic/', 'js/worker/', 'js/seed/',
    'experiments/dynamic-meta/', 'experiments/js_dogfood/',
    'experiments/issue-1580/release-registry/'].some(prefix => path.startsWith(prefix))
    || ['rust/tests/web/dynamic-meta.test.mjs', 'package.json', 'bun.lock', '.bun-version',
      'js/parser-cache-primordials.js', 'js/seed-record-readers.js', 'js/seed_loader.js', 'js/worker-bootstrap-responses.js',
      'js/worker-modules.js'].includes(path)) return true;
  // The download contract discovers every shell script, including new paths.
  if (path.endsWith('.sh')) return true;
  if (path.startsWith('data/parity/issue-1584-cnl/') || NATIVE_REGRESSION_INPUTS.has(path) || ['scripts/ci-clippy-profile.sh',
    'scripts/ci-pull-request-admission.mjs', 'scripts/lib/documentation-paths.mjs'].includes(path)) return true;
  if (isDocumentation(path) || NON_NATIVE_FILES.has(path)) return false;
  // The isolated data-file target parses all LiNo and cached source JSON.
  if (path.startsWith('data/')) return path.endsWith('.lino')
    || (path.startsWith('data/cache/') && path.endsWith('.json'));
  // The native workflow contracts discover every workflow and traverse local calls.
  if (path.startsWith('.github/workflows/')) return true;
  return !NON_NATIVE_PREFIXES.some(prefix => path.startsWith(prefix));
}
// Issue #1637: `.gitkeep` placeholders (Hive Mind's task-details commit and its
// revert) carry no behaviour, so on their own they select no check.
export function isInertPath(path) {
  return path === '.gitkeep' || path.endsWith('/.gitkeep');
}
// Classify conservatively: extra lightweight checks are cheaper than missed changes.
// `verifiedPushRange` marks paths that come from a push whose previous head
// already passed this workflow (see selectChangedPaths). An empty range then
// means nothing changed, not an unknown change.
export function admission(paths, {verifiedPushRange = false} = {}) {
  assert(Array.isArray(paths) && paths.every(path => typeof path === 'string'));
  const relevant = paths.filter(path => !isInertPath(path)
    && !['experiments/', 'dev/log/', 'docs/case-studies/'].some(prefix => path.startsWith(prefix)));
  const code = relevant.some(path => !isDocumentation(path));
  return Object.fromEntries(['rs-changed', 'toml-changed', 'docs-changed', 'workflow-changed',
    'pipeline-changed', 'agentic-routing-changed', 'any-code-changed', 'js-changed',
    'ts-changed', 'rust-changed', 'release-pending', 'native-type-check'].map(key => [key,
      key === 'release-pending' ? false : key === 'docs-changed' ? relevant.some(isDocumentation)
        : key === 'native-type-check' ? (!verifiedPushRange && paths.length === 0) || paths.some(nativeCompileInput)
        : code]));
}
export function versionIn(text) {
  // Use Python 3.11+'s standard TOML parser. Parsing the complete document
  // prevents table/string decoys and
  // duplicate keys from turning an invalid manifest into an unchanged version.
  const parser = fileURLToPath(new URL('./lib/cargo-package-version.py', import.meta.url));
  const version = JSON.parse(execFileSync('python3', ['-I', parser], {
    input: text, encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  }));
  assert(typeof version === 'string' && version.length > 0, 'literal package version required');
  return version;
}
export function checkVersions(head, base) {
  assert.equal(versionIn(head), versionIn(base), 'Use a changelog fragment instead of changing the crate version');
}
function git(args) {
  return execFileSync('git', args, {encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024});
}
// Spool Git's complete NUL inventory instead of imposing execFileSync's stdout
// buffer limit on a valid large change. Decode bounded chunks; no path is dropped.
function gitPathInventory(args) {
  const directory=mkdtempSync(join(tmpdir(),'formal-ai-admission-inventory-'));
  let descriptor;
  try {
    const file=join(directory,'paths');
    descriptor=openSync(file,'wx',0o600);
    execFileSync('git',args,{stdio:['ignore',descriptor,'pipe'],timeout:15000,maxBuffer:4*1024*1024});
    closeSync(descriptor);descriptor=undefined;descriptor=openSync(file,'r');
    // Refuse malformed path bytes; replacement characters could change classification.
    // Streaming preserves code points split between chunks and literal BOM path names.
    const buffer=Buffer.alloc(32768),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),paths=[];
    let pending='',bytes=0,count;
    while((count=readSync(descriptor,buffer,0,buffer.length,null))>0) {
      bytes+=count;
      const parts=(pending+decoder.decode(buffer.subarray(0,count),{stream:true})).split('\0');
      pending=parts.pop();
      for(const path of parts)if(path)paths.push(path);
    }
    pending+=decoder.decode();
    assert.equal(pending,'','complete NUL-terminated Git inventory required');
    if(process.env.FORMAL_AI_CI_VERBOSE==='true')
      console.error(JSON.stringify({admissionInventory:{bytes,paths:paths.length}}));
    return paths;
  } finally {
    if(descriptor!==undefined)closeSync(descriptor);
    rmSync(directory,{recursive:true,force:true});
  }
}
export function changedPaths(event, before, invoke = git) {
  const inventory=args=>invoke===git?gitPathInventory(args):invoke(args).split('\0').filter(Boolean);
  if (event === 'pull_request') {
    const parents = invoke(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(/\s+/u);
    assert(parents.length === 3, 'PR admission requires the checked-out synthetic merge commit');
    return inventory(['diff', '--no-renames', '--name-only', '-z', parents[1], parents[2]]);
  }
  // Bot dispatch checks the whole branch against the latest default branch.
  const base = event === 'workflow_dispatch' ? 'origin/main' : before;
  assert(base && !/^0+$/u.test(base), 'known comparison base required');
  return inventory(['diff', '--no-renames', '--name-only', '-z', base, 'HEAD']);
}

const SOURCE_READ_LIMIT = 4 * 1024 * 1024;
const GIT_SHA = /^[a-f0-9]{40}$/u;

/**
 * Issue #1637: on `pull_request` `synchronize` the paths GitHub filters with,
 * and `changedPaths` returns, cover the whole pull request. A push that only
 * reverts a `.gitkeep` therefore re-ran every check the pull request ever
 * selected. This returns the pushed range when it is safe to judge the push
 * alone, and null otherwise. Safe means: the checked-out merge commit is built
 * from the pushed head, the push only appended commits to the previous head,
 * and the previous head has a successful run of this same workflow. Any
 * missing or unexpected answer widens back to the full pull request diff.
 */
export function pushRangeCandidate(env) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || env.GITHUB_EVENT_ACTION !== 'synchronize') return null;
  const before = env.GITHUB_EVENT_BEFORE ?? '', after = env.GITHUB_EVENT_AFTER ?? '';
  if (!GIT_SHA.test(before) || !GIT_SHA.test(after) || before === after) return null;
  // GITHUB_WORKFLOW_REF: owner/repo/.github/workflows/release.yml@refs/pull/1/merge
  const workflow = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/\.github\/workflows\/([A-Za-z0-9_.-]+\.ya?ml)@/u
    .exec(env.GITHUB_WORKFLOW_REF ?? '')?.[1];
  const repository = env.GITHUB_REPOSITORY ?? '';
  if (!workflow || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) return null;
  return {before, after, workflow, repository};
}
/** true: a successful run exists; false: none; null: the answer is not trustworthy. */
export async function previousHeadPassed({repository, workflow, sha, token, fetcher = globalThis.fetch,
  timeoutMs = 10000}) {
  if (typeof token !== 'string' || !token.trim() || typeof fetcher !== 'function') return null;
  const deadline = Date.now() + timeoutMs, controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = await boundedGithubJson(fetcher, 'repos/' + repository + '/actions/workflows/' + workflow
      + '/runs?head_sha=' + sha + '&event=pull_request&status=success&per_page=1', token, controller.signal,
    () => assert(Date.now() < deadline, 'previous head lookup deadline exceeded'));
    if (!Number.isSafeInteger(body?.total_count) || !Array.isArray(body.workflow_runs)) return null;
    if (body.total_count === 0) return false;
    const run = body.workflow_runs[0];
    return run?.head_sha === sha && run.conclusion === 'success' ? true : null;
  } catch { return null; } finally { clearTimeout(timer); controller.abort(); }
}
/** Select the paths the admission classifies; `range` says which comparison produced them. */
export async function selectChangedPaths({env = process.env, invoke = git, fetcher = globalThis.fetch,
  log = message => console.error(message)} = {}) {
  const full = () => ({range: 'full', paths: changedPaths(env.GITHUB_EVENT_NAME, env.GITHUB_EVENT_BEFORE, invoke)});
  const candidate = pushRangeCandidate(env);
  if (!candidate) return full();
  const {before, after} = candidate;
  try {
    const parents = invoke(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(/\s+/u);
    if (parents.length !== 3 || parents[2] !== after) {
      log('Push range rejected: the checked-out merge commit is not built from ' + after + '; comparing the full pull request.');
      return full();
    }
    // Throws unless `before` is a reachable ancestor (a force push or rebase is judged as a whole).
    invoke(['merge-base', '--is-ancestor', before, after]);
  } catch {
    log('Push range rejected: ' + before + ' is not an ancestor of ' + after + '; comparing the full pull request.');
    return full();
  }
  const passed = await previousHeadPassed({repository: candidate.repository, workflow: candidate.workflow,
    sha: before, token: env.GITHUB_TOKEN || env.GH_TOKEN, fetcher});
  if (passed !== true) {
    log('Push range rejected: previous head ' + before + (passed === false ? ' has no successful '
      : ' could not be verified for a successful ') + candidate.workflow + ' run; comparing the full pull request.');
    return full();
  }
  const inventory = invoke === git ? gitPathInventory : args => invoke(args).split('\0').filter(Boolean);
  log('Comparing ' + before + ' to ' + after + ' (push range; the previous head passed ' + candidate.workflow + ').');
  return {range: 'push', paths: inventory(['diff', '--no-renames', '--name-only', '-z', before, after])};
}
/**
 * Outputs of `detect`. Besides the admission keys:
 * - `admission-range` says whether the push range or the full pull request was judged;
 * - `pull-request-code-changed` always judges the full pull request, for checks of the
 *   whole change such as the changelog fragment, which a narrow push must not skip.
 */
export async function detectOutputs({env = process.env, invoke = git, fetcher = globalThis.fetch,
  log = message => console.error(message)} = {}) {
  const {range, paths} = await selectChangedPaths({env, invoke, fetcher, log});
  if (env.FORMAL_AI_CI_VERBOSE === 'true') console.error(JSON.stringify({admissionRange: {range, paths}}));
  const result = admission(paths, {verifiedPushRange: range === 'push'});
  const whole = range === 'push' ? admission(changedPaths(env.GITHUB_EVENT_NAME, env.GITHUB_EVENT_BEFORE, invoke)) : result;
  return {...result, 'admission-range': range, 'pull-request-code-changed': whole['any-code-changed']};
}
function sourceIdentity(value, repository, suffix) {
  const url = new URL(value);
  assert(url.origin === 'https://api.github.com' && !url.username && !url.password
    && !url.search && !url.hash
    && decodeURIComponent(url.pathname) === '/repos/' + repository + '/' + suffix,
  'base source API identity mismatch');
}
async function boundedGithubJson(fetcher, endpoint, token, signal, available) {
  available();
  let response;
  try {
    response = await fetcher('https://api.github.com/' + endpoint, {method:'GET', redirect:'error', signal,
      headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,
        'X-GitHub-Api-Version':'2022-11-28'}});
  } catch { throw new Error('base source API transport failed'); }
  available();
  assert(response.status === 200 && !response.redirected, 'base source API read denied or unavailable');
  assert(response.body && typeof response.body.getReader === 'function', 'base source body unavailable');
  const reader = response.body.getReader(), chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      available();
      if (chunk.done) break;
      assert(chunk.value instanceof Uint8Array, 'base source response bytes required');
      bytes += chunk.value.byteLength;
      assert(bytes <= SOURCE_READ_LIMIT, 'base source response exceeds byte bound');
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks,bytes));
  return JSON.parse(text);
}
async function completeSourceTree(read, repository, sha) {
  assert(GIT_SHA.test(sha), 'base source tree SHA required');
  const value = await read('git/trees/' + sha);
  assert(value.sha === sha && value.truncated === false && Array.isArray(value.tree),
    'complete exact base source tree required');
  sourceIdentity(value.url,repository,'git/trees/'+sha);
  const names = new Set();
  for (const entry of value.tree) {
    assert(typeof entry.path === 'string' && entry.path.length > 0
      && !entry.path.includes('/') && !['.','..'].includes(entry.path)
      && !names.has(entry.path), 'unique nonrecursive source tree paths required');
    names.add(entry.path);
  }
  return value.tree;
}
async function baseManifestEntry(read, repository, tree) {
  const root = await completeSourceTree(read,repository,tree);
  const cargo = root.find(entry=>entry.path==='Cargo.toml');
  if (cargo !== undefined) return {entry:cargo,path:'Cargo.toml'};
  const rust = root.find(entry=>entry.path==='rust');
  assert(rust?.type==='tree' && rust.mode==='040000' && GIT_SHA.test(rust.sha),
    'base Cargo manifest missing');
  sourceIdentity(rust.url,repository,'git/trees/'+rust.sha);
  const entries = await completeSourceTree(read,repository,rust.sha);
  const entry = entries.find(value=>value.path==='Cargo.toml');
  assert(entry, 'base Cargo manifest missing');
  return {entry,path:'rust/Cargo.toml'};
}
async function sourceManifestBlob(read, repository, entry) {
  assert(entry.type==='blob' && ['100644','100755'].includes(entry.mode)
    && GIT_SHA.test(entry.sha), 'regular base Cargo manifest blob required');
  assert(Number.isSafeInteger(entry.size) && entry.size > 0 && entry.size <= SOURCE_READ_LIMIT,
    'bounded base Cargo manifest size required');
  sourceIdentity(entry.url,repository,'git/blobs/'+entry.sha);
  const value = await read('git/blobs/'+entry.sha);
  sourceIdentity(value.url,repository,'git/blobs/'+entry.sha);
  assert(value.sha===entry.sha && value.encoding==='base64' && value.size===entry.size
    && typeof value.content==='string', 'exact base Cargo blob required');
  const content=value.content.replace(/[\r\n]/gu,'');
  assert(/^[A-Za-z0-9+/]*={0,2}$/u.test(content), 'base Cargo blob encoding required');
  const bytes=Buffer.from(content,'base64');
  assert(bytes.toString('base64')===content && bytes.length===value.size,
    'canonical base Cargo blob encoding and size required');
  assert(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===entry.sha,
    'base Cargo Git blob identity mismatch');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
/** Read one latest-base manifest through small immutable Git objects, never a Git fetch. */
export async function readBaseManifest({repository,base,token,fetcher=globalThis.fetch,now=Date.now,report=()=>{}}) {
  assert(typeof repository==='string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)
    && repository.split('/').every(part=>!['.','..'].includes(part)), 'valid repository required');
  assert(typeof base==='string' && /^[a-zA-Z0-9_./-]+$/u.test(base) && !base.startsWith('-'),
    'valid base branch required');
  assert(typeof token==='string' && token.trim().length>0, 'explicit GitHub read token required');
  const started=now(), deadline=started+15000, controller=new AbortController();
  const observation={schema:'base-manifest-observation/v1',repository,base,phase:'ref',endpoint:null,
    status:null,baseCommit:null,path:null,blobSHA:null,requests:0,deadlineMilliseconds:15000};
  const summary=outcome=>({...observation,outcome,elapsedMs:Math.max(0,now()-started)});
  const available=()=>assert(Number.isFinite(now()) && now()<deadline, 'base source aggregate deadline exceeded');
  let timer;
  const expired=new Promise((_,reject)=>{
    timer=setTimeout(()=>{controller.abort();reject(new Error('base source aggregate deadline exceeded'));},15000);
  });
  const observe=async()=>{
    const read=suffix=>{
      observation.phase=suffix.split('/')[1];observation.endpoint='repos/'+repository+'/'+suffix;
      observation.status=null;
      const transport=async(url,options)=>{
        observation.requests++;
        const response=await fetcher(url,options);
        observation.status=Number.isInteger(response.status)?response.status:null;
        return response;
      };
      return boundedGithubJson(transport,observation.endpoint,token,controller.signal,available);
    };
    const ref=await read('git/ref/heads/'+encodeURIComponent(base));
    assert(ref.ref==='refs/heads/'+base && ref.object?.type==='commit' && GIT_SHA.test(ref.object.sha),
      'exact base commit ref required');
    sourceIdentity(ref.url,repository,'git/refs/heads/'+base);
    sourceIdentity(ref.object.url,repository,'git/commits/'+ref.object.sha);
    const commit=await read('git/commits/'+ref.object.sha);
    assert(commit.sha===ref.object.sha && GIT_SHA.test(commit.tree?.sha), 'exact base commit required');
    sourceIdentity(commit.url,repository,'git/commits/'+commit.sha);
    sourceIdentity(commit.tree.url,repository,'git/trees/'+commit.tree.sha);
    observation.baseCommit=commit.sha;
    const selected=await baseManifestEntry(read,repository,commit.tree.sha);
    observation.path=selected.path;
    observation.blobSHA=GIT_SHA.test(selected.entry.sha)?selected.entry.sha:null;
    const manifest=await sourceManifestBlob(read,repository,selected.entry);
    available();
    return manifest;
  };
  try {
    const manifest=await Promise.race([observe(),expired]);
    report(summary('observed'));
    return manifest;
  } catch(error) {
    const reason=error instanceof assert.AssertionError?error.message
      : error.message==='base source aggregate deadline exceeded'?error.message
      : error.name==='SyntaxError'?'invalid base source JSON'
      : error.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'invalid base source UTF8'
      : 'base source transport or body unavailable';
    const diagnostic={...summary('unavailable'),reason};
    report(diagnostic);
    throw new Error('base source observation failed: '+JSON.stringify(diagnostic));
  } finally { clearTimeout(timer); controller.abort(); }
}

async function main(mode) {
  if (mode === 'detect') {
    const result = await detectOutputs();
    for (const [key, value] of Object.entries(result)) {
      const line = `${key}=${value}\n`;
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
      process.stdout.write(line);
    }
  } else {
    assert.equal(mode, 'version');
    if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
    // Branch names are caller-controlled; every pull request needs the version check.
    const base = process.env.GITHUB_BASE_REF || 'main';
    assert(/^[a-zA-Z0-9_./-]+$/u.test(base) && !base.startsWith('-'), 'valid base branch required');
    const manifest = await readBaseManifest({repository:process.env.GITHUB_REPOSITORY,base,
      token:process.env.GH_TOKEN || process.env.GITHUB_TOKEN,report:record=>console.log(JSON.stringify(record))});
    const head = ['Cargo.toml', 'rust/Cargo.toml'].find(existsSync);
    assert(head, 'head manifest required');
    checkVersions(readFileSync(head, 'utf8'), manifest);
    console.log('Package version unchanged.');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1;});
}
