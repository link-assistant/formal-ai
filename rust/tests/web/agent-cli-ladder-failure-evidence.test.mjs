import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {referenceEntry,PRIMITIVES} from '../../../experiments/agent_cli_e2e/issue-707-reference.mjs';
const runner=process.env.LADDER_RUNNER_SOURCE??new URL('../../../experiments/issue_1028_agent_cli_ladder/run.sh',import.meta.url);
const source=fs.readFileSync(runner,'utf8');
const from=source.indexOf('  effect="$work/agent-ladder-effects/node-');
const to=source.indexOf('  VERIFIED_EFFECTS["$id"]=',from);
assert.ok(from>=0&&to>from);
const fragment=source.slice(from,to);
for(const [code,gitFailure,missingEffect] of [[0,false],[1,false],[7,false],[7,true],[0,true],[0,false,true]])test('verifier evidence persists with status '+code+' and capture failure '+gitFailure,()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ladder-evidence-'));
 try{
  const work=path.join(temp,'work'),session=path.join(temp,'session');
  fs.mkdirSync(path.join(work,'.agent-ladder'),{recursive:true});
  fs.mkdirSync(path.join(work,'agent-ladder-effects'));fs.mkdirSync(session);
  const proof=path.join(work,'.agent-ladder','proof.md');fs.writeFileSync(proof,'node_path=leaf\nresult\n');
  const effect=path.join(work,'agent-ladder-effects','node-leaf.lino');fs.writeFileSync(effect,'node_path=leaf\n');
  const verifier=path.join(temp,'verify.sh');
  fs.writeFileSync(verifier,'#!/bin/bash\nprintf "compile failed\\n" > "$LADDER_VERIFY_LOG_DIR/verify.tsv"\nprintf "full native diagnostic\\n" > "$LADDER_VERIFY_LOG_DIR/cargo-test-module.log"\nprintf "verdict\\n"\nprintf "stderr diagnostic\\n" >&2\nexit '+code+'\n');fs.chmodSync(verifier,0o700);
  if(missingEffect)fs.unlinkSync(effect);
  const shell='git(){ printf "owned source diff\\n"; return "$GIT_FAILURE"; }\nrun(){\n'+fragment+'return 0\n}\nrun\n';
  const result=spawnSync('bash',['-c',shell],{encoding:'utf8',env:{
    ...process.env,GIT_FAILURE:gitFailure?'42':'0',work,session_dir:session,proof,
    id:'leaf',depth:'5',OUT:temp,leaf_span:'1-1',child_diffs:'',VERIFY_NODE:verifier,left:'',right:'',criterion_path:'source.rs',
    criterion_marker:'marker',criterion_guard:'guard',RUN_LOG:path.join(temp,'run.tsv')}});
  assert.equal(result.status,code===0&&!gitFailure&&!missingEffect?0:1);
  assert.equal(fs.readFileSync(path.join(session,'verifier-stdout.log'),'utf8'),'verdict\n');
  assert.equal(fs.readFileSync(path.join(session,'verifier-stderr.log'),'utf8'),'stderr diagnostic\n');
  for(const file of ['proof.md',...missingEffect?[]:['effect.lino'],'verify.tsv','cargo-test-module.log','change.diff'])assert.ok(fs.statSync(path.join(session,file)).size>0);
  if(code===0&&(gitFailure||missingEffect))assert.match(fs.readFileSync(path.join(temp,'run.tsv'),'utf8'),/artifact_capture_failure/);
  if(code!==0)assert.match(fs.readFileSync(path.join(temp,'run.tsv'),'utf8'),/leaf\tFAIL\tverdict/);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});

// Replays main run 45018538750 without building the native test harness.
test('the ladder deadline leaves the in-progress native verifier evidence in the upload directory', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-deadline-'));
  try {
    const work = path.join(temp, 'work');
    const session = path.join(temp, 'session');
    const proof = path.join(work, '.agent-ladder', 'proof.md');
    const effect = path.join(work, 'agent-ladder-effects', 'node-leaf.lino');
    fs.mkdirSync(path.dirname(proof), {recursive: true});
    fs.mkdirSync(path.dirname(effect));
    fs.mkdirSync(session);
    fs.writeFileSync(proof, 'node_path=leaf\nresult\n');
    fs.writeFileSync(effect, 'node_path=leaf\n');
    const verifier = path.join(temp, 'verify.sh');
    fs.writeFileSync(verifier, [
      '#!/usr/bin/env bash',
      'logs="${LADDER_VERIFY_LOG_DIR:-$1/.agent-ladder}"',
      'printf "compile\\tok\\n" > "$logs/verify.tsv"',
      'printf "running one exact test\\n" > "$logs/cargo-test-module.log"',
      'printf "started native verification\\n" >&2',
      'sleep 8',
    ].join('\n'), {mode: 0o700});
    const wrapper = fileURLToPath(new URL('../../../scripts/run-with-budget-warning.sh', import.meta.url));
    const shell = 'git() { printf "owned source diff\\n"; }\nrun() {\n' + fragment + 'return 0\n}\nrun\n';
    const result = spawnSync('bash', [wrapper, '1', 'Ladder verifier fixture', 'bash', '-c', shell], {
      encoding: 'utf8',
      env: {
        ...process.env,
        work, session_dir: session, proof, id: 'leaf', depth: '5',
        OUT: temp, leaf_span: '1-1', child_diffs: '', VERIFY_NODE: verifier,
        left: '', right: '', criterion_path: 'source.rs', criterion_marker: 'marker', criterion_guard: 'guard',
        RUN_LOG: path.join(temp, 'run.tsv'),
        TEST_BUDGET_ENFORCE: 'true', TEST_BUDGET_GRACE_SECONDS: '0',
      },
    });
    assert.equal(result.status, 124, result.stderr);
    assert.equal(fs.readFileSync(path.join(session, 'verify.tsv'), 'utf8'), 'compile\tok\n');
    assert.equal(fs.readFileSync(path.join(session, 'cargo-test-module.log'), 'utf8'), 'running one exact test\n');
    assert.equal(fs.readFileSync(path.join(session, 'verifier-stderr.log'), 'utf8'), 'started native verification\n');
    assert.equal(fs.readFileSync(path.join(session, 'proof.md'), 'utf8'), 'node_path=leaf\nresult\n');
    assert.equal(fs.readFileSync(path.join(session, 'effect.lino'), 'utf8'), 'node_path=leaf\n');
    assert.equal(fs.readFileSync(path.join(session, 'change.diff'), 'utf8'), 'owned source diff\n');
    assert.equal(fs.existsSync(path.join(temp, 'run.tsv')), false);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

// Pull-request twins of two E2E harness contracts that only `main` exercised
// (issue #1639, main run 45636781871). The harnesses live under experiments/,
// whose tests never run before merge, so each break surfaced only after it
// landed. They live here, not in a new file, because the hosted JavaScript
// capacity cohort pins the set of rust/tests/web owners.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');

test('Agent CLI report replays share the resumed session identity with Formal AI', () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(root, '.github/workflows/agent-cli-e2e.yml'), 'utf8'));
  const steps = workflow.jobs['agent-cli-e2e'].steps;
  const install = steps.find(step => step.name === 'Install @link-assistant/agent CLI');
  const version = /@link-assistant\/agent@(\d+)\.(\d+)\.\d+(?=\s|$)/u.exec(install.run);
  assert.ok(version && (Number(version[1]) > 0 || Number(version[2]) >= 28),
    'the pinned client supports sendSessionId');
  const replayInputs = steps.find(step => step.id === 'ledger').with.paths.trim().split(/\s+/u);

  for (const script of [
    'experiments/agent_cli_e2e/run_issue_687.sh',
    'experiments/agent_cli_e2e/run_issue_771.sh',
    'experiments/agent_cli_e2e/run_issue_822.sh',
    'experiments/issue_714_agentic_mode/run_report_e2e.sh',
  ]) {
    assert.ok(steps.some(step => step.run === script), script);
    assert.ok(replayInputs.includes(path.posix.dirname(script)), script);
    const source = fs.readFileSync(path.join(root, script), 'utf8');
    const configSource = source.match(/cat > opencode\.json <<EOF\n([\s\S]+?)\nEOF/u)?.[1];
    assert.ok(configSource, script);
    const options = JSON.parse(configSource.replaceAll('\\$', '$')
      .replaceAll('$PORT', '8080')).provider['formal-ai'].options;
    assert.equal(new URL(options.baseURL).hostname, '127.0.0.1', script);
    assert.equal(options.sendSessionId, true, script);
    assert.match(source, /FORMAL_AI_REPORT_CLIENT=agent/u, script);
    assert.match(source, /agent_report_session "\$(?:FORMAL_AI_DIALOG_LOG_DIR|DIALOG_DIR)"/u, script);
  }
});

test('issue #1656: the hosted client-execution report receives its persisted observations', async () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(root, '.github/workflows/agent-cli-e2e.yml'), 'utf8'));
  const scenario = Object.values(workflow.jobs).flatMap(job => job.steps ?? [])
    .find(step => step.env?.EXPECT_FILE === 'client-execution-learning-report.lino');
  assert.ok(scenario);

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'execution-learning-'));
  try {
    const fixture = 'data/meta/issue-716-execution-learning.lino';
    const harness = 'experiments/agent_cli_e2e/run_agent_cli.sh';
    for (const file of [fixture, harness]) fs.mkdirSync(path.join(temp, path.dirname(file)), {recursive: true});
    fs.copyFileSync(path.join(root, fixture), path.join(temp, fixture));
    fs.writeFileSync(path.join(temp, harness), '#!/usr/bin/env bash\nprintf "%s" "$TASK"\n', {mode: 0o700});

    const run = spawnSync('bash', ['-ec', scenario.run], {
      cwd: temp, env: {...process.env, TASK: scenario.env.TASK}, encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const {WorkerHost} = await import('../../../js/server/worker-host.mjs');
    const {ensureNodeHost} = await import('../../../js/server/node-host-install.mjs');
    await ensureNodeHost({worker: new WorkerHost()}, {sourceUsageRustGrammar: false});
    const {route, planReportStep} = await import('../../../js/agentic/learning_report.mjs');
    const report = route(scenario.env.TASK);
    assert.equal(report.path, scenario.env.EXPECT_FILE);
    assert.equal(planReportStep(report, scenario.env.TASK, [], ['write']).kind, 'final');
    const plan = planReportStep(report, run.stdout, [], ['write']);
    assert.equal(plan.kind, 'tool_calls', JSON.stringify(plan));
    const written = JSON.parse(plan.calls[0].arguments);
    assert.equal(written.path, scenario.env.EXPECT_FILE);
    assert.ok(written.content.includes(scenario.env.EXPECT_TEXT));
    assert.match(written.content, /^  decision "awaiting_human_review"$/mu);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

test('issue #1656: only the matrix constraints case denies live reads', () => {
  const source = fs.readFileSync(path.join(root, 'experiments/agentic_cli_matrix/run_leg.sh'), 'utf8');
  assert.match(source, /^case_constraints\(\) \{\n  FORMAL_AI_NETWORK=denied matrix_start_stack constraints /mu);
  assert.equal(source.match(/FORMAL_AI_NETWORK=denied/gu)?.length, 1);
});

test('issue #1689: the hosted matrix rejects a missing installed-client pin', () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(root, '.github/workflows/agentic-cli-matrix.yml'), 'utf8'));
  const step = Object.values(workflow.jobs).flatMap(job => job.steps ?? [])
    .find(step => step.run?.includes('experiments/agentic_cli_matrix/run_leg.sh'));
  assert.equal(step?.env.MATRIX_REQUIRE_PINNED_CLIENT, '1');

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-client-pin-'));
  try {
    const result = spawnSync('bash', ['experiments/agentic_cli_matrix/run_leg.sh'], {
      cwd: root,
      env: {
        ...process.env,
        ARTIFACTS: path.join(temp, 'artifacts'),
        BIN: process.execPath,
        CLIENT: 'opencode',
        MATRIX_RESOLVED_DIR: path.join(temp, 'resolved'),
        MATRIX_REQUIRE_PINNED_CLIENT: step.env.MATRIX_REQUIRE_PINNED_CLIENT,
      },
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /opencode: no executable pin recorded by install_client\.sh/u);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

test('the hosted matrix leaves time for evidence after the leg deadline', () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(root, '.github/workflows/agentic-cli-matrix.yml'), 'utf8'));
  const job = workflow.jobs.matrix;
  const step = job.steps.find(step => step.run?.includes('experiments/agentic_cli_matrix/run_leg.sh'));
  const upload = job.steps.find(step => step.name === 'Upload recorded transcripts');
  assert.equal(step.env.MATRIX_CANCEL_ON_PARENT_EXIT, '1');
  assert.ok(step.env.TEST_BUDGET_SECONDS + 25 < step['timeout-minutes'] * 60, 'allow the inner grace and kill checks');
  assert.ok(step['timeout-minutes'] < job['timeout-minutes'], 'allow the job to upload partial evidence');
  assert.match(upload.if, /always\(\)/u);
});

test('closing the leg also stops a client in a nested timeout group', {
  skip: process.platform !== 'linux' || spawnSync('/usr/bin/setpriv', ['--pdeathsig', 'TERM', 'true']).status !== 0,
}, () => {
  const fixture = [
    'source experiments/agentic_cli_matrix/lib.sh',
    '"$1" 7 env CONFIG_DIR="fixture config" bash -c \'printf "client-started %s\\n" "$CONFIG_DIR"; sleep 5; echo client-escaped\'',
    'exit "$?"',
  ].join('\n');
  // Wait for EOF even if the budget wrapper exited while the detached
  // process still owns its pipe. The fixture itself always stops in seconds.
  const capture = 'output="$("$@" 2>&1)"; status=$?; printf "%s\\n" "$output"; exit "$status"';
  const run = launcher => spawnSync('bash', ['-c', capture, 'capture',
    'bash', 'scripts/run-with-budget-warning.sh', '2', 'Agentic matrix fixture',
    'bash', '-c', fixture, 'fixture', launcher,
  ], {
    cwd: root,
    env: {
      PATH: '/usr/bin:/bin',
      HOME: os.homedir(),
      MATRIX_CANCEL_ON_PARENT_EXIT: '1',
      TEST_BUDGET_GRACE_SECONDS: '0',
      TEST_BUDGET_POLL_SECONDS: '0.1',
    },
    encoding: 'utf8',
    timeout: 12000,
  });
  const baseline = run('timeout');
  assert.ifError(baseline.error);
  assert.equal(baseline.status, 124, baseline.stdout);
  assert.match(baseline.stdout, /^client-started fixture config$/mu);
  assert.match(baseline.stdout, /^client-escaped$/mu);

  const supervised = run('matrix_timeout');
  assert.ifError(supervised.error);
  assert.equal(supervised.status, 124, supervised.stdout);
  assert.match(supervised.stdout, /^client-started fixture config$/mu);
  assert.doesNotMatch(supervised.stdout, /^client-escaped$/mu);
});

// `computer-use --plan` and `computer-use --agent-mode` output for the first
// held-out case, captured from the CI binary of 7f664bb80 and trimmed to the
// fields the reference reads.
const explicitPlan='[{"arguments":{"confirmed":true,"content":"alpha\\nbeta\\ngamma\\n","path":"input/notes.txt"},"primitive":"fs.write"},'
 +'{"arguments":{"confirmed":true,"input":"input/notes.txt","operation":"count_lines","output":"reports/count_lines-notes.txt"},"primitive":"shell.run"},'
 +'{"arguments":{"archive":"out/notes.fai","confirmed":true,"paths":["reports/count_lines-notes.txt"]},"primitive":"archive.pack"},'
 +'{"arguments":{"path":"out/notes.fai"},"primitive":"fs.read"}]';
const prompt='Count the lines in the notes and archive the result';
const explicitText=prompt+'\n```computer-use\n'+explicitPlan+'\n```\n';
const outcome=()=>({
 verified:true,
 plan:{
  id:'synthesized-computer_use_resource_notes-computer_use_count_lines-computer_use_pack_archive',
  steps:['FsWrite','ShellRun','ArchivePack','FsRead'].map(primitive=>({primitive})),
 },
 steps:['fs.write','shell.run','archive.pack','fs.read'].map(primitive=>({primitive})),
});

test('issue #1639: the #707 reference compares the explicit plan in one naming scheme',()=>{
 const entry=referenceEntry({outcome:outcome(),caseId:'notes_count_and_pack',prompt,explicitText});
 assert.deepEqual(entry,{
  case_id:'notes_count_and_pack',
  prompt,
  plan_id:'computer-use-3c7f830591e4a0536b4e83bd',
  learned_plan_id:outcome().plan.id,
  // The verifier maps these serde variant names back through PRIMITIVES.
  steps:['FsWrite','ShellRun','ArchivePack','FsRead'],
 });
 for(const variant of entry.steps)assert.ok(PRIMITIVES[variant],variant);
});

test('the #707 reference still rejects a plan that differs from local synthesis',()=>{
 const reordered=outcome();reordered.steps.reverse();
 assert.throws(()=>referenceEntry({outcome:reordered,caseId:'c',prompt,explicitText}),/explicit plan differs/u);
 const drifted=outcome();drifted.plan.steps[1].primitive='HttpFetch';
 assert.throws(()=>referenceEntry({outcome:drifted,caseId:'c',prompt,explicitText}),/local plan and executed steps differ/u);
 const unverified={...outcome(),verified:false};
 assert.throws(()=>referenceEntry({outcome:unverified,caseId:'c',prompt,explicitText}),/did not verify/u);
 const recalled=outcome();recalled.plan.id='recalled-x';
 assert.throws(()=>referenceEntry({outcome:recalled,caseId:'c',prompt,explicitText}),/recalled, not synthesized/u);
});

test('the #707 harness derives its reference through the shared module',()=>{
 const harness=fs.readFileSync(path.join(root,'experiments/agent_cli_e2e/run_issue_707_generalization.sh'),'utf8');
 assert.match(harness,/experiments\/agent_cli_e2e\/issue-707-reference\.mjs/u);
 assert.doesNotMatch(harness,/node -e/u);
});

test('issue #1639: every harness launch that traces requests also enables the trace level',()=>{
 // The `[trace] POST` header is a trace-level event since #1592 (ec6ade5cd);
 // the default level is debug, so FORMAL_AI_TRACE_REQUESTS=1 alone logs no
 // request and every evidence projection counted zero posts.
 const skip=new Set(['.git','node_modules','target','dev']);
 const harnesses=[];
 const walk=relative=>{
  for(const entry of fs.readdirSync(path.join(root,relative),{withFileTypes:true})){
   if(skip.has(entry.name))continue;
   const next=relative?relative+'/'+entry.name:entry.name;
   if(entry.isDirectory())walk(next);else if(entry.name.endsWith('.sh'))harnesses.push(next);
  }
 };
 walk('');
 let launches=0;
 for(const harness of harnesses){
  const lines=fs.readFileSync(path.join(root,harness),'utf8').split('\n');
  lines.forEach((line,index)=>{
   if(/^\s*#/u.test(line)||!/\bFORMAL_AI_TRACE_REQUESTS=(1|true)\b/u.test(line))return;
   launches++;
   assert.match(lines.slice(index,index+4).join('\n'),/\bFORMAL_AI_LOG_LEVEL=trace\b/u,harness+':'+(index+1));
  });
 }
 assert.ok(launches>=60,'expected every harness launch in the repository to be scanned, saw '+launches);
 const authoring=fs.readFileSync(path.join(root,'rust/src/authoring_loop.rs'),'utf8');
 if(/"FORMAL_AI_TRACE_REQUESTS",\s*"1"/u.test(authoring))assert.match(authoring,/"FORMAL_AI_LOG_LEVEL",\s*"trace"/u);
});

test('main run 52481126146 reopens a title-only TUI once without replaying a dispatched task', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-title-'));
  const title = {
    path: '/api/openai/v1/chat/completions', status: 200, request_tools: [], response_tool_calls: [],
    request_body: JSON.stringify({messages: [{role: 'system', content: 'You are a title generator. You output ONLY a thread title.'}]}),
  };
  const run = rows => {
    fs.writeFileSync(path.join(dir, 'proxy.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'));
    const result = spawnSync('bash', ['-c', `
      source experiments/agentic_cli_matrix/lib.sh
      PROXY_LOG="$ARTIFACTS/proxy.jsonl"
      matrix_run_interactive() {
        echo launch
        MATRIX_CLIENT_LOG="$ARTIFACTS/$1/client.log"
        MATRIX_CLIENT_STATUS=130
        echo quit > "$MATRIX_CLIENT_LOG"
        echo 130 > "$ARTIFACTS/$1/client-status"
      }
      matrix_run_interactive_read interactive fixture
    `], {cwd: root, env: {...process.env, ARTIFACTS: dir}, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.match(/^launch$/gm)?.length;
  };
  try {
    fs.mkdirSync(path.join(dir, 'interactive'));
    assert.equal(run([{path: '/health', status: 200}, {path: '/v1/models', status: 200}, title]), 2);
    assert.equal(fs.readFileSync(path.join(dir, 'interactive/title-only.log'), 'utf8'), 'quit\n');
    for (const rows of [
      [], [title, title], [title, {...title, request_tools: ['read']}],
      [{...title, response_tool_calls: ['read']}], [{...title, status: 500}],
      [{...title, request_body: 'invalid'}], [{...title, request_body: '{"messages":[{"role":"user","content":"read alpha.txt"}]}'}],
    ]) assert.equal(run(rows), 1);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
