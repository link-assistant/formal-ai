// Issue #1187: GitHub credentials are optional in every workflow.
//
// R1187-3 / R1187-7: a dispatch of release.yml runs the checks unless a release
// mode is chosen, and every job that writes (release, publish, tag, Pages) can
// run on a dispatch only for an explicit release mode on `refs/heads/main`.
// The JavaScript twin of `release_dispatch_needs_an_explicit_mode_and_main` in
// rust/tests/unit/issue_1187_credentials.rs, over the same structural rule.
//
// R1187-8 (mechanism): with no AUTOMATION_* secret the resolver's own script
// reports layer `default` in its output and job summary, and the dispatcher's
// own script, run against this repository's workflows with a recording `gh`,
// dispatches every pull_request workflow in checks mode on the bot branch, so
// no check waits for an approval. The acceptance run itself needs an
// `issues: labeled` event, which runs the default branch's workflow file, so it
// can only happen after the merge.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import {checksDispatchContract} from "../../../scripts/lib/checks-dispatch-contract.mjs";
import {assertReleaseDispatchAuthority} from "./default-branch-build-policy/release-dispatch-authority.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (relative) => readFileSync(path.join(REPO_ROOT, relative), "utf8");

// The `on:` block of a workflow.
function triggerBlock(body) {
  const lines = body.split("\n");
  const start = lines.findIndex((line) => /^on:(\s|$)/.test(line));
  if (start < 0) return "";
  const block = [];
  for (const line of lines.slice(start + 1)) {
    if (line && !line.startsWith(" ") && !line.startsWith("#")) break;
    block.push(line);
  }
  return block.join("\n");
}

test("R1187-3 / R1187-7: release dispatch defaults to checks and production effects require main and explicit mode", () => {
  assertReleaseDispatchAuthority(read(".github/workflows/release.yml"));
  const manifest = read("docs/integration-manifest.md");
  assert.ok(!manifest.split("\n- ").filter((row) => row.startsWith("`pending:`"))
    .some((row) => row.includes("`.github/workflows/release.yml` — #1187 R3")),
  "the R3 guard is applied, so no pending R3 row remains");
});

// The `run: |` script of the composite-action step with the given id.
function stepScript(action, id) {
  const lines = action.split("\n");
  const step = lines.findIndex((line) => line.trim() === `- id: ${id}`);
  assert.ok(step >= 0, `step ${id} exists`);
  const run = lines.findIndex((line, index) => index > step && line.trim() === "run: |");
  const indent = lines[run].indexOf("run:") + 2;
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }
  return body.join("\n");
}

function scratch() {
  return mkdtempSync(path.join(tmpdir(), "formal-ai-1187-"));
}

test("R1187-8 mechanism: with no AUTOMATION_* secret the resolver reports layer default", () => {
  const dir = scratch();
  try {
    const output = path.join(dir, "output");
    const summary = path.join(dir, "summary");
    writeFileSync(output, "");
    writeFileSync(summary, "");
    const log = execFileSync("bash", ["-c", stepScript(read(".github/actions/automation-token/action.yml"), "resolve")], {
      env: {
        PATH: process.env.PATH,
        APP_ID: "",
        APP_PRIVATE_KEY: "",
        AUTOMATION_TOKEN: "",
        FALLBACK_TOKEN: "ghs_default_job_token",
        REPOSITORIES: "",
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
      },
      encoding: "utf8",
    });
    assert.match(log, /automation-token: layer=default/);
    const outputs = readFileSync(output, "utf8");
    assert.match(outputs, /^layer=default$/m);
    assert.match(outputs, /^token=ghs_default_job_token$/m);
    assert.match(readFileSync(summary, "utf8"), /layer: `default`/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("R1187-8 mechanism: the self-authored workflow dispatches checks at layer default", () => {
  const workflow = read(".github/workflows/self-authored-pull-request.yml");
  assert.match(workflow, /issues:\n\s+types: \[labeled\]/);
  assert.match(workflow, /github\.event\.label\.name == 'formal-ai-solve'/);
  assert.match(workflow, /if: steps\.automation\.outputs\.layer == 'default' && steps\.author\.outputs\.authored == 'true'\n\s+uses: \.\/\.github\/actions\/dispatch-checks/);
  assert.match(workflow, /pull-request: \$\{\{ steps\.author\.outputs\.pull-request \}\}/);
  assert.match(workflow, /actions: write/);
  const author = read(".github/actions/author-with-formal-ai/action.yml");
  const outputs = author.slice(author.indexOf("\noutputs:"), author.indexOf("\nruns:"));
  assert.match(outputs, /\n {2}pull-request:/);
  assert.match(outputs, /\n {2}authored:/);
});

test("R1187-8 mechanism: the dispatcher starts every pull_request workflow declaring checks mode", () => {
  const dir = scratch();
  try {
    const calls = path.join(dir, "calls");
    writeFileSync(calls, "");
    const gh = path.join(dir, "gh");
    writeFileSync(gh, `#!/usr/bin/env bash
case "$1 $2" in
  "pr view")
    case "$*" in
      *headRefName*) echo "formal-ai/self-authored-42" ;;
      *headRefOid*) echo "0123456789abcdef" ;;
    esac ;;
  "workflow run") printf '%s\\n' "$*" >> "${calls}" ;;
esac
`);
    chmodSync(gh, 0o755);
    const output = path.join(dir, "output");
    writeFileSync(output, "");
    execFileSync("bash", ["-c", stepScript(read(".github/actions/dispatch-checks/action.yml"), "dispatch")], {
      cwd: REPO_ROOT,
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        PR_NUMBER: "https://github.com/link-assistant/formal-ai/pull/42",
        WORKFLOWS: "",
        GH_TOKEN: "ghs_default_job_token",
        REPOSITORY: "link-assistant/formal-ai",
        GITHUB_OUTPUT: output,
      },
      encoding: "utf8",
    });
    const dispatched = new Map(readFileSync(calls, "utf8").trim().split("\n").filter(Boolean)
      .map((line) => [line.split(" ")[2], line]));
    assert.ok(dispatched.has("layered-ci.yml"), "actual multi-choice Layered CI must receive checks dispatch");
    assert.ok(dispatched.has("self-development-status.yml"), "ordinary status workflow comments cannot suppress checks");
    for (const line of dispatched.values()) {
      assert.match(line, /--ref formal-ai\/self-authored-42 /);
      assert.match(line, /-f mode=checks -f pull-request=/);
    }
    // This independent inventory mirrors the explicit native policy exclusions.
    // Never derive expected eligibility from the helper under test.
    const excluded = new Set(["desktop-release.yml", "external-benchmarks.yml", "hive-original-delivery.yml",
      "self-authored-pull-request.yml", "issue-1028-agent-ladder.yml"]);
    const pullRequestWorkflows = readdirSync(path.join(REPO_ROOT, ".github", "workflows"))
      .filter((name) => name.endsWith(".yml"))
      .filter((name) => /\n {2}pull_request:/.test(triggerBlock(read(`.github/workflows/${name}`)).replace(/^/, "\n")));
    assert.ok(pullRequestWorkflows.length > 5, "the repository has pull_request workflows");
    for (const name of pullRequestWorkflows) {
      assert.equal(dispatched.has(name), !excluded.has(name), `${name} dispatched: ${dispatched.has(name)}`);
    }
    assert.ok(dispatched.has("release.yml"), "release.yml is dispatched in checks mode");
    assert.match(readFileSync(output, "utf8"), /dispatched<<EOF\n[\s\S]*release\.yml/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('R1187-7: unsafe release guards and missing publication authority fail the policy', () => {
  const source = read('.github/workflows/release.yml');
  for (const [mutate, rejection] of [
    [jobs => { jobs['manual-release'].if = "github.ref == 'refs/heads/main'"; }, /can write.*checks/u],
    [jobs => { jobs['changelog-pr'].if = "github.event.inputs.release_mode == 'changelog-pr'"; }, /can write.*feature/u],
    [jobs => { jobs['release-preflight'].steps[1].env.PREFLIGHT_MODE = 'release'; }, /release.*report/su],
    [jobs => { jobs['dispatch-published-source-checks'].if += " || needs.manual-release.result == 'failure'"; }, /needs a successful release/u],
    [jobs => { jobs['self-authored-after-publication'].needs = []; }, /self-authored-after-publication/u],
    [jobs => { jobs['self-authored-after-publication'].needs = ['self-authored-after-publication']; }, /cyclic release dependencies/u],
  ]) {
    const workflow = YAML.parse(source);
    mutate(workflow.jobs);
    assert.throws(() => assertReleaseDispatchAuthority(YAML.stringify(workflow)), rejection);
  }
});

const dispatchFixture = (options = '[checks, regenerate-translations]', extra = '') => [
  'name: Checks fixture', 'on:', '  pull_request:', '  workflow_dispatch:', '    inputs:',
  '      mode:', '        type: choice', '        default: checks', '        options: ' + options,
  '      pull-request:', '        type: string', extra, 'jobs:', '  check:', '    runs-on: ubuntu-latest',
  '    steps:', '      - run: echo checks',
].filter(Boolean).join('\n') + '\n';

test('checks dispatch structurally recognizes effective defaults and rejects decoys', () => {
  const valid = dispatchFixture();
  assert.equal(checksDispatchContract(read('.github/workflows/layered-ci.yml')), true);
  assert.equal(checksDispatchContract(valid), true);
  assert.equal(checksDispatchContract(valid.replace("on:\n", "on:\n  # *after* &prose !not-a-tag <<: comment\n")), true);
  assert.equal(checksDispatchContract(valid.replace("on:\n", "on: # valid trigger comment\n")), true);
  assert.equal(checksDispatchContract(valid.replace('        default: checks\n', '')), true);
  const block = valid.replace('        options: [checks, regenerate-translations]',
    "        options:\n          - 'checks' # only dispatched value\n          - regenerate-translations");
  assert.equal(checksDispatchContract(block), true);
  const required = '      context:\n        type: string\n        required: true\n        default: safe';
  assert.equal(checksDispatchContract(dispatchFixture('[checks]', required)), true);
  const invalid = [
    valid.replace('        type: choice', '        type: choice\n          forged: nested-body'),
    valid.replace('      mode:', '      mode:\n        required: false\n          forged: nested-body'),
    valid.replace('        options: [checks, regenerate-translations]',
      '        options: [checks, regenerate-translations]\n        description: simple\n          forged: nested-body'),
    valid.replace('[checks, regenerate-translations]', '[rechecks, regenerate-translations]'),
    valid.replace('[checks, regenerate-translations]', '[checks, checks]'),
    valid.replace('default: checks', 'default: regenerate-translations'),
    valid.replace('[checks, regenerate-translations]', "'[checks]'"),
    valid.replace('  pull_request:', '  pull_request_target:'),
    valid.replace('      mode:', '      mode: &borrowed'),
    valid.replace('    inputs:', '    inputs: {mode: checks}'),
    valid.replace('      mode:', '      <<: *borrowed\n      mode:'),
    valid.replace('      mode:', '\t  mode:'),
    valid + 'on:\n  pull_request:\n',
    valid.replace('    inputs:', '    inputs:\n    inputs:'),
    valid.replace('      mode:', '      mode:\n      mode:'),
    valid.replace('        default: checks', '        default: checks\n        default: checks'),
    valid.replace('        options: [checks, regenerate-translations]',
      '        options: [checks]\n        options: [checks]'),
    valid.replace('        options: [checks, regenerate-translations]',
      '        description: |\n          options: [checks]'),
    valid.replace('        options: [checks, regenerate-translations]', '')
      + '\n# options: [checks]\n',
    valid.replace('        options: [checks, regenerate-translations]', '')
      .replace('      - run: echo checks', '      - run: |\n          options: [checks]'),
    dispatchFixture('[checks]', required.replace('\n        default: safe', '')),
    dispatchFixture('[checks]', '      context:\n        type: boolean\n        required: true\n        default: nope'),
    dispatchFixture('[checks]', '      context:\n        type: unknown\n        required: false'),
  ];
  for (const source of invalid) assert.equal(checksDispatchContract(source), false, source);
});

test('recording gh dispatches only structurally declared checks contracts in a scratch workflow set', () => {
  const dir = scratch();
  try {
    mkdirSync(path.join(dir, '.github', 'workflows'), {recursive: true});
    mkdirSync(path.join(dir, 'scripts', 'lib'), {recursive: true});
    for (const name of ['checks-dispatch-contract.mjs', 'ci-speed-workflows.mjs']) {
      copyFileSync(path.join(REPO_ROOT, 'scripts', 'lib', name), path.join(dir, 'scripts', 'lib', name));
    }
    const workflows = new Map([
      ['valid.yml', dispatchFixture('[checks]')],
      ['extended.yml', dispatchFixture()],
      ['authoring.yml', dispatchFixture('[checks, author]').replace('default: checks', 'default: author')],
      ['run-decoy.yml', dispatchFixture().replace('        options: [checks, regenerate-translations]', '')
        .replace('      - run: echo checks', '      - run: |\n          options: [checks]')],
      ['other-input.yml', dispatchFixture().replace('        options: [checks, regenerate-translations]',
        '      decoy:\n        type: choice\n        options: [checks]')],
    ]);
    for (const [name, source] of workflows) writeFileSync(path.join(dir, '.github', 'workflows', name), source);
    const calls = path.join(dir, 'calls'), output = path.join(dir, 'output');
    writeFileSync(calls, '');
    writeFileSync(output, '');
    const gh = path.join(dir, 'gh');
    writeFileSync(gh, '#!/usr/bin/env bash\nset -eu\ncase "$1 $2" in\n'
      + '  "pr view") case "$*" in *headRefName*) echo bot/fixture ;; *headRefOid*) echo 0123456789abcdef ;; *) exit 71 ;; esac ;;\n'
      + '  "workflow run") printf "%s\\n" "$*" >> "' + calls + '" ;;\n'
      + '  *) exit 71 ;;\nesac\n');
    chmodSync(gh, 0o755);
    execFileSync('bash', ['-c', stepScript(read('.github/actions/dispatch-checks/action.yml'), 'dispatch')], {
      cwd: dir,
      env: {PATH: dir + ':' + process.env.PATH, PR_NUMBER: '42', WORKFLOWS: [...workflows.keys()].join(' '),
        GH_TOKEN: 'private-fixture-token', REPOSITORY: 'fixture/repository', GITHUB_OUTPUT: output},
      encoding: 'utf8', timeout: 10000,
    });
    const lines = readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean);
    assert.deepEqual(lines.map(line => line.split(' ')[2]).sort(), ['extended.yml', 'valid.yml']);
    for (const line of lines) {
      assert.match(line, /--ref bot\/fixture -f mode=checks -f pull-request=42$/u);
      assert.equal(line.split('mode=').length - 1, 1);
      assert.doesNotMatch(line, /mode=(?:author|regenerate-translations|publish|release)/u);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});


test('dispatch consumes paginated REST files with the supported gh CLI flags', {timeout: 30000}, () => {
  const dir = scratch();
  try {
    mkdirSync(path.join(dir, '.github', 'workflows'), {recursive: true});
    mkdirSync(path.join(dir, 'scripts', 'lib'), {recursive: true});
    for (const name of ['checks-dispatch-contract.mjs', 'ci-speed-workflows.mjs', 'documentation-paths.mjs']) {
      copyFileSync(path.join(REPO_ROOT, 'scripts', 'lib', name), path.join(dir, 'scripts', 'lib', name));
    }
    const light = ['documentation-policy.yml', 'links.yml', 'web-ui-boundary.yml', 'workflows.yml'];
    for (const name of [...light, 'native.yml']) {
      writeFileSync(path.join(dir, '.github', 'workflows', name), dispatchFixture('[checks]'));
    }
    const calls = path.join(dir, 'calls'), output = path.join(dir, 'output');
    const pages = [Array.from({length: 100}, (_, index) => ({filename: `docs/page-${index}.md`,
      status: 'modified', sha: 'a'.repeat(40), patch: '@@ example REST metadata'})), [{filename: 'docs/last.md'}]];
    const gh = path.join(dir, 'gh');
    writeFileSync(gh, `#!/usr/bin/env node
const fs = require('node:fs'), args = process.argv.slice(2);
fs.appendFileSync(process.env.FIXTURE_CALLS, JSON.stringify(args) + '\\n');
if (args[0] === 'pr') {
  const field = args[args.indexOf('--json') + 1];
  console.log({headRefName: 'bot/fixture', headRefOid: 'a'.repeat(40), changedFiles: 101}[field]);
} else if (args[0] === 'api') {
  if (args.includes('--slurp') && (args.includes('--jq') || args.includes('--template'))) {
    console.error('the --slurp option is not supported with --jq or --template'); process.exit(1);
  }
  if (process.env.FIXTURE_API_FAILURE === 'true') process.exit(1);
  process.stdout.write(process.env.FIXTURE_PAGES);
} else if (args[0] !== 'workflow' || args[1] !== 'run') process.exit(71);
`);
    chmodSync(gh, 0o755);
    for (const fixture of [
      {name: 'complete docs', pages, expected: light},
      {name: 'renamed from source', pages: [pages[0], [{filename: 'docs/last.md', previous_filename: 'src/main.rs'}]], expected: [...light, 'native.yml']},
      {name: 'missing final page', pages: [pages[0]], expected: [...light, 'native.yml']},
      {name: 'API failure', pages, failure: true, expected: [...light, 'native.yml']},
      {name: 'explicit subset', pages, workflows: 'native.yml', expected: ['native.yml']},
    ]) {
      writeFileSync(calls, ''); writeFileSync(output, '');
      execFileSync('bash', ['-c', stepScript(read('.github/actions/dispatch-checks/action.yml'), 'dispatch')], {
        cwd: dir, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
        env: {...process.env, PATH: dir + ':' + process.env.PATH, PR_NUMBER: '42', WORKFLOWS: fixture.workflows ?? '',
          REPOSITORY: 'fixture/repository', GITHUB_OUTPUT: output, FIXTURE_CALLS: calls,
          FIXTURE_PAGES: JSON.stringify(fixture.pages), FIXTURE_API_FAILURE: String(fixture.failure ?? false)},
      });
      const observed = readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line));
      const dispatched = observed.filter(args => args[0] === 'workflow').map(args => args[2]).sort();
      assert.deepEqual(dispatched, fixture.expected.toSorted(), fixture.name);
      const api = observed.filter(args => args[0] === 'api');
      assert.equal(api.length, fixture.workflows ? 0 : 1, fixture.name);
      for (const args of api) {
        assert.ok(args.includes('--paginate') && args.includes('--slurp'));
        assert.ok(args.includes('repos/fixture/repository/pulls/42/files?per_page=100'));
        assert.ok(!args.includes('--jq') && !args.includes('--template'));
      }
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
