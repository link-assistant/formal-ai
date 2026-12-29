import {ownedPushRequest} from '../../../scripts/work-item-qualification/push-policy.mjs';
import {createCommandCapture} from '../../../scripts/work-item-qualification/command-capture.mjs';
import {acquireWorkItemRuntime, hiveRuntimeMounts, hiveSolveArgs, runtimeIsolation} from '../../../scripts/work-item-qualification/published-runtime.mjs';
import {verifyPublishedSlimRuntime} from '../../../scripts/lib/hive-delivery-release.mjs';
import {checksDispatchContract} from '../../../scripts/lib/checks-dispatch-contract.mjs';
// Focused hosted-effect contracts; actual hosted execution remains separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {startBroker} from '../../../scripts/work-item-qualification/transport-broker.mjs';
import {requireWorkItemOwner,cleanupWorkItemReceipt} from '../../../scripts/work-item-qualification/cleanup-contract.mjs';
import {ownedTaskBody} from '../../../scripts/work-item-qualification/fixtures.mjs';
import {explicitUnknownTerminal,cleanQualificationPass,replayedWorkItemRecord} from '../../../scripts/work-item-qualification/trace-oracle.mjs';
import {WorkerHost} from '../../../js/server/worker-host.mjs';
import {installNodeHost} from '../../../js/agentic/node-host.mjs';
import {planChatStepResolved} from '../../../js/agentic/planner.mjs';
import {workItemRecordOf,parsesAsJsonObject} from '../../../js/agentic/work_item_report.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const hash='a'.repeat(40),head='b'.repeat(40),policyHash='c'.repeat(64),inputHash='d'.repeat(64);
const owner={schema:'formal-ai-hive-effect-owner/v1',taskMode:'work-item-1483',repository:'link-assistant/formal-ai',
  run:123,attempt:1,protocolCommit:hash,selectedSource:hash,scope:'pr-1495',policyHash,inputHash,tools:['agent','claude','codex']};
const run={id:123,run_attempt:1,head_sha:hash,path:'.github/workflows/work-item-qualification.yml',event:'workflow_dispatch',status:'completed',
  repository:{full_name:owner.repository},head_repository:{full_name:owner.repository}};

test('work-item qualification authenticates the runtime before any hosted write', () => {
  const runner = fs.readFileSync(new URL('../../../scripts/work-item-qualification/run-work-item-qualification.mjs', import.meta.url), 'utf8');
  const firstWrite = runner.indexOf("await api('repos/'+repository+'/git/trees',{method:'POST'");
  const preflight = runner.indexOf('await acquireWorkItemRuntime(');
  assert(preflight > 0 && preflight < firstWrite);
  assert.match(runner, /docker\.splice\(1,0,\.\.\.runtimeIsolation,'--entrypoint',''\)/u);
  assert.match(runner, /solveArgv:\[\.\.\.hiveSolveArgs,\.\.\.argv\]/u);
  assert.match(runner, /\.\.\.hiveRuntimeMounts\(hive\)/u);
  assert.doesNotMatch(runner, /resolveDraftImages|:\/usr\/local\/bin\/formal-ai:ro/u);
  const workflowSource = fs.readFileSync(new URL('../../../.github/workflows/work-item-qualification.yml', import.meta.url), 'utf8');
  assert(checksDispatchContract(workflowSource));
  const workflow = YAML.parse(workflowSource);
  assert.deepEqual(workflow.on.pull_request['branches-ignore'], ['e2e/**']);
  assert.deepEqual(workflow.jobs['runtime-preflight'].permissions, {contents: 'read'});
  assert.match(workflow.jobs['runtime-preflight'].if,
    /^github\.event_name == 'pull_request' \|\| \(github\.event_name == 'workflow_dispatch' && github\.ref != 'refs\/heads\/main' && inputs\.mode == 'checks' && inputs\.real-github-e2e != true\)$/u);
  assert.match(workflow.jobs.admission.if, /github\.ref == 'refs\/heads\/main' && inputs\.real-github-e2e == true/u);
  assert.equal(workflow.jobs.qualification.if, "github.ref == 'refs/heads/main'");
  assert(workflow.jobs.qualification.needs.includes('admission'));
  assert(!JSON.stringify(workflow).includes('work-item-current-binary'));
  for (const job of [workflow.jobs['runtime-preflight'], workflow.jobs.qualification]) {
    assert(job.steps.some(step => step.run === 'npm ci --omit=dev --ignore-scripts --no-audit --no-fund'
      && step['working-directory'] === 'scripts/work-item-qualification/runtime-dependencies'));
  }
});

function publishedSlimFixture(size = 600_000_000) {
  const repository = 'ghcr.io/link-assistant/formal-ai';
  const manifest = JSON.stringify({schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json',
    config: {digest: 'sha256:' + 'f'.repeat(64), size: 20},
    layers: [{digest: 'sha256:' + 'e'.repeat(64), size}]});
  const image = repository + '@sha256:' + digest(manifest);
  const index = JSON.stringify({schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests: [{digest: 'sha256:' + digest(manifest), size: Buffer.byteLength(manifest),
      platform: {os: 'linux', architecture: 'amd64'}}]});
  const indexRef = repository + '@sha256:' + digest(index);
  const expected = {source: hash, version: '0.359.8', binarySha256: inputHash, run: 123, attempt: 1};
  const receipt = {version: 1, image: indexRef, source_commit: hash, package_version: expected.version,
    producer_run: '123', producer_attempt: '1', executable: {path: '/usr/local/bin/formal-ai', sha256: inputHash},
    version_output: 'formal-ai ' + expected.version};
  const fetcher = async url => {
    if (url.startsWith('https://ghcr.io/token?')) return new Response('{"token":"fixture"}');
    if (url.endsWith('sha256:' + digest(index))) return new Response(index);
    if (url.endsWith('sha256:' + digest(manifest))) return new Response(manifest);
    throw Error('unexpected registry request ' + url);
  };
  return {image, indexRef, expected, receipt, fetcher};
}

test('work-item qualification selects the admitted slim platform digest within the compressed transfer budget', async () => {
  const {image, indexRef, expected, receipt, fetcher} = publishedSlimFixture();
  assert.deepEqual(await verifyPublishedSlimRuntime(receipt, expected, fetcher), {
    image, index: indexRef, version: expected.version, compressedBytes: 600_000_000
  });
  for (const change of [{source_commit: head}, {producer_attempt: '2'}, {executable: {...receipt.executable, sha256: policyHash}}]) {
    await assert.rejects(verifyPublishedSlimRuntime({...receipt, ...change}, expected, fetcher));
  }
  const oversized = publishedSlimFixture(9_608_575_363);
  await assert.rejects(verifyPublishedSlimRuntime(oversized.receipt, oversized.expected, oversized.fetcher), /2 GiB transfer budget/u);
});

test('work-item runtime preflight checks the actual CLI and offline Hive checkout against the admitted bytes', async () => {
  const {image, expected} = publishedSlimFixture();
  const imageId = 'sha256:' + policyHash, hive = '/checkout/.hive-mind', calls = [];
  let observedBinary = inputHash;
  let bootOutput = 'Error: Invalid GitHub URL for solve command\n';
  const command = async (program, args, options) => {
    calls.push({program, args, options});
    let result;
    if (program === 'git') result = hash + '\n';
    else if (args[0] === 'pull') result = '';
    else if (args[0] === 'image') result = JSON.stringify([{Id: imageId, RepoDigests: [image]}]);
    else if (args.includes('/bin/sh')) result = '/home/box/bin:/usr/bin\n' + observedBinary +
      '  /usr/local/bin/formal-ai\nformal-ai 0.359.8\ncodex-cli 0.147.0\n';
    else return {status: 1, cleanup_complete: true, stdout: Buffer.alloc(0), stderr: Buffer.from(bootOutput)};
    return {stdout: Buffer.from(result), stderr: Buffer.alloc(0)};
  };
  const options = {command, hive, hiveSource: hash, tool: 'codex',
    publishedRuntime: {slim: {image, version: expected.version}, binarySha256: inputHash}};
  const result = await acquireWorkItemRuntime(options);
  assert.equal(result.clientVersion, 'codex-cli 0.147.0');
  assert.deepEqual(calls[1], {program: 'docker', args: ['pull', image], options: {timeout: 600_000}});
  const prefix = ['run', '--rm', '--user', 'box', ...runtimeIsolation];
  assert.deepEqual(calls[3].args.slice(0, prefix.length), prefix);
  const mounts = hiveRuntimeMounts(hive);
  assert.equal(mounts[0], hive + ':/opt/current-hive:ro');
  assert.match(mounts[1], /\/runtime-dependencies:\/opt\/work-item-runtime:ro$/u);
  assert.deepEqual(hiveSolveArgs, ['--import', '/opt/work-item-runtime/preload.mjs', '/opt/current-hive/src/solve.mjs']);
  assert.deepEqual(calls[4].args, [...prefix, '--volume', mounts[0], '--volume', mounts[1],
    '--entrypoint', '', imageId, 'node', ...hiveSolveArgs, 'not-an-issue-url', '--only-prepare-command', '--no-tool-update']);
  assert.deepEqual(calls[4].options, {requireSuccess: false});
  bootOutput = 'TypeError: fetch failed\n';
  await assert.rejects(acquireWorkItemRuntime(options), /must reach its URL validator offline/u);
  observedBinary = policyHash;
  calls.length = 0;
  await assert.rejects(acquireWorkItemRuntime(options), /slim binary must match/u);
  assert.equal(calls.length, 4);
});

function fixture(){
  const expectedFixture={title:'Controlled task',body:'Observed contract without a final patch'};
  const receipt={schema:'formal-ai-work-item-owned-task/v1',owner:structuredClone(owner),repository:owner.repository,
    source:hash,tool:'agent',task:'original-documentation',baseBranch:'e2e/work-item/123/agent/original-documentation',
    baseCommit:hash,issueNumber:77,pullRequestNumber:78,head,job:321,complete:false,failure:'real test failed'};
  receipt.issueBodySha256=digest(ownedTaskBody(expectedFixture,owner,receipt.tool,receipt.task));
  const job={id:321,name:'Actual Hive agent work-item original-documentation',status:'completed',
    started_at:'2026-11-01T00:00:00Z',completed_at:'2026-11-01T00:05:00Z'};
  const issue={number:77,title:expectedFixture.title,body:ownedTaskBody(expectedFixture,owner,receipt.tool,receipt.task),
    user:{login:'github-actions[bot]'},state:'open',created_at:'2026-11-01T00:01:00Z',comments:0,
    labels:[{name:'e2e-task'},{name:'no-formal-ai-draft'}]};
  const pr={number:78,merged:false,merged_at:null,state:'open',base:{ref:receipt.baseBranch,repo:{full_name:owner.repository}},
    head:{ref:'issue-77-candidate',sha:head,repo:{full_name:owner.repository}}};
  const effects=[], saved=[];let protectedBranch=false,uncertainComment=false;
  const api=async(endpoint,{method='GET',body}={})=>{
    if(method!=='GET'){
      effects.push({endpoint,method,body});
      if(uncertainComment&&method==='POST')throw Error('uncertain write; must not retry');
      if(method==='PATCH'&&endpoint.endsWith('/issues/77'))issue.state='closed';
      if(method==='PATCH'&&endpoint.endsWith('/pulls/78'))pr.state='closed';
      return {};
    }
    if(endpoint.endsWith('/issues/77'))return structuredClone(issue);
    if(endpoint.endsWith('/pulls/78'))return structuredClone(pr);
    if(endpoint.includes('/comments'))return [];
    if(endpoint.includes('/pulls?'))return [structuredClone(pr)];
    if(endpoint.includes('/rules/branches/'))return protectedBranch?[{type:'deletion',ruleset_id:9}]:[];
    if(endpoint.includes('/git/ref/heads/'))return {object:{sha:endpoint.includes('issue-77')?head:hash}};
    throw Error('unexpected fake endpoint '+endpoint);
  };
  return {expectedFixture,receipt,job,issue,pr,effects,saved,api,
    protect(){protectedBranch=true;},uncertain(){uncertainComment=true;},
    options(){return {receipt,owner,run,jobs:[job],api,expectedFixture,save:row=>saved.push(structuredClone(row))};}};
}
test('cleanup accepts only this terminal exact-source workflow owner',()=>{
  assert.equal(requireWorkItemOwner({owner,run,policyHash,inputHash}),owner);
  for(const changed of [{status:'in_progress'},{head_sha:'e'.repeat(40)},{path:'.github/workflows/other.yml'},{run_attempt:2}])
    assert.throws(()=>requireWorkItemOwner({owner,run:{...run,...changed},policyHash,inputHash}));
});
test('failed actual task is closed with failed status and exact owned refs only',async()=>{
  const f=fixture(),result=await cleanupWorkItemReceipt(f.options());
  assert.equal(result.outcome,'failed');assert.equal(result.state,'complete');
  assert.match(f.effects[0].body.body,/outcome: failed/);
  assert.equal(f.effects.find(row=>row.method==='PATCH'&&row.endpoint.endsWith('/issues/77')).body.state_reason,'not_planned');
  assert.equal(f.effects.filter(row=>row.method==='DELETE').length,2);
  assert(f.effects.every(row=>!row.endpoint.endsWith('/main')));
  const passed=fixture();passed.receipt.complete=true;delete passed.receipt.failure;
  await cleanupWorkItemReceipt(passed.options());
  assert.equal(passed.effects.find(row=>row.method==='PATCH'&&row.endpoint.endsWith('/issues/77')).body.state_reason,'completed');
});
test('a human or changed requirement prevents every cleanup mutation',async()=>{
  for(const change of [f=>f.issue.user.login='person',f=>f.issue.body+=' changed',f=>f.pr.head.sha='e'.repeat(40),f=>f.pr.merged=true]){
    const f=fixture();change(f);await assert.rejects(cleanupWorkItemReceipt(f.options()));assert.deepEqual(f.effects,[]);
  }
});
test('protected owned branches remain accurately recorded residue',async()=>{
  const f=fixture();f.protect();const result=await cleanupWorkItemReceipt(f.options());
  assert.equal(result.state,'protected-residue');assert.equal(result.retained.length,2);
  assert.equal(f.effects.filter(row=>row.method==='DELETE').length,0);
});
test('an expected unsupported negative case stays unresolved even when its oracle passes',async()=>{
  const f=fixture();f.receipt.complete=true;f.receipt.taskDisposition='unresolved';delete f.receipt.failure;
  const result=await cleanupWorkItemReceipt(f.options());assert.equal(result.outcome,'unresolved');
  assert.match(f.effects[0].body.body,/outcome: unresolved/);
  assert.equal(f.effects.find(row=>row.method==='PATCH'&&row.endpoint.endsWith('/issues/77')).body.state_reason,'not_planned');
});
test('uncertain comment write is attempted once and does not proceed to closes or deletes',async()=>{
  const f=fixture();f.uncertain();await assert.rejects(cleanupWorkItemReceipt(f.options()),/uncertain write/);
  assert.equal(f.effects.length,1);assert.equal(f.effects[0].method,'POST');
});
test('unsupported oracle needs explicit final unknown evidence and false verification',()=>{
  const unknown=explicitUnknownTerminal(JSON.stringify({schema:'repository-work-item-controller/v1',
    terminalState:'evidence_unavailable',verified:false,missingEvidence:[{kind:'image',status:'unavailable'}]}));
  assert.deepEqual([unknown.disposition,unknown.verified,unknown.unresolvedEvidence],['gap',false,true]);
  assert.equal(explicitUnknownTerminal('planned not executed').disposition,'unknown');
  const legacy=explicitUnknownTerminal(JSON.stringify({schema:'repository-work-item-evidence/v1',reason:'MissingReadTool',
    authored:false,verified:false,requirements:[{text:'unknown image',status:'unbound'}]}));
  assert.deepEqual([legacy.disposition,legacy.verified,legacy.unresolvedEvidence],['gap',false,true]);
  assert.equal(explicitUnknownTerminal(JSON.stringify({verified:true,terminalState:'gap',missingEvidence:[]})).unresolvedEvidence,false);
  // Issue #1483: every evidence terminal is a gap, and a named gap travels with it.
  for(const reason of ['NoRepositoryReference','AttachmentEvidenceUnavailable','ExternalEvidenceUnavailable','RelatedEvidenceUnread']){
    const terminal=explicitUnknownTerminal(JSON.stringify({schema:'repository-work-item-evidence/v1',reason,authored:false,verified:false,
      requirements:[{text:'read the referenced page',status:'unbound'}],unresolved:[{kind:'related'}]}));
    assert.deepEqual([terminal.disposition,terminal.terminal,terminal.gap],['gap',reason,null],reason);
  }
  const named=explicitUnknownTerminal(JSON.stringify({schema:'repository-work-item-evidence/v1',reason:'EvidenceCollected',gap:'RequestedInterfaceAbsent',
    authored:false,verified:false,requirements:[],unresolved:[]}));
  assert.deepEqual([named.disposition,named.gap,named.unresolvedEvidence],['gap','RequestedInterfaceAbsent',false]);
});
test('unsupported oracle recovers a work-item record by replaying the captured request, not by parsing the report',async()=>{
  // Issue #1560: the answer is a localized report; the record is kept in the trace.
  await installNodeHost(new WorkerHost({}));
  const tools=['web_fetch','write_file','bash'],messages=[{role:'user',content:'Solve https://github.com/link-assistant/formal-ai/issues/1069 in this checkout as one whole task.'}];
  const retrieval=await planChatStepResolved(messages,tools);assert.equal(retrieval.kind,'tool_calls');
  messages.push({role:'assistant',tool_calls:[{id:'call-1',type:'function',function:{name:retrieval.calls[0].tool,arguments:retrieval.calls[0].arguments}}]},
    {role:'tool',tool_call_id:'call-1',content:'Output: Issue #1069\n\nProduce a legitimate release with no fabricated evidence.\nAdding a bypass flag to check-self-development-release.rs is not acceptable.\n__formal_ai_exit=0\nExit Code: 0'});
  const final=await planChatStepResolved(messages,tools);
  assert.equal(final.kind,'final');assert.equal(parsesAsJsonObject(final.answer),false);
  assert.equal(explicitUnknownTerminal(final.answer).disposition,'unknown');
  const exchange={request_body:JSON.stringify({messages}),request_tools:tools};
  const record=await replayedWorkItemRecord(exchange,final.answer,planChatStepResolved,workItemRecordOf);
  assert.ok(record);assert.deepEqual(record,workItemRecordOf(final));
  const terminal=explicitUnknownTerminal(final.answer,record);
  assert.deepEqual([terminal.disposition,terminal.verified,terminal.unresolvedEvidence,terminal.terminal],['gap',false,true,'MissingReadTool']);
  // A text the replay does not reproduce recovers no record.
  assert.equal(await replayedWorkItemRecord(exchange,final.answer+' ',planChatStepResolved,workItemRecordOf),null);
  assert.equal(await replayedWorkItemRecord({request_body:'not json',request_tools:tools},final.answer,planChatStepResolved,workItemRecordOf),null);
});
async function brokerFixture(fn){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'work-item-broker-test-')),rpc=directory+'/rpc';fs.mkdirSync(rpc);
  const calls=[],events=[],policy={repository:owner.repository,issueNumber:77,baseBranch:'e2e/work-item/123/agent/original-documentation',
    baseCommit:hash,mirror:directory+'/frozen.git',privateDirectory:directory+'/private',privateMirror:directory+'/private/git'};
  const broker=startBroker({directory:rpc,policy,observe:row=>events.push(row),execute:(file,args)=>{
    calls.push({file,args});return {status:0,stdout:Buffer.from('{}'),stderr:Buffer.alloc(0)};
  }});
  let count=0;
  async function request(value){
    const name=String(++count);fs.writeFileSync(rpc+'/'+name+'.request.json',JSON.stringify(value));
    const target=rpc+'/'+name+'.response.json',deadline=Date.now()+2000;
    while(!fs.existsSync(target)){assert(Date.now()<deadline);await new Promise(resolve=>setTimeout(resolve,10));}
    return JSON.parse(fs.readFileSync(target));
  }
  try{await fn({request,calls,events,policy});}finally{broker.stop();fs.rmSync(directory,{recursive:true,force:true});}
}
test('actual gh read transport freezes contents refs and denies current answer history',async()=>brokerFixture(async f=>{
  assert.equal((await f.request({kind:'gh',args:['api','repos/'+owner.repository+'/contents/docs/guide.md?ref=main']})).status,0);
  assert.match(f.calls[0].args.at(-1),new RegExp('ref='+hash+'$'));
  const count=f.calls.length;
  for(const endpoint of ['/commits/main','/contents/../README.md','/git/blobs/'+head])
    assert.equal((await f.request({kind:'gh',args:['api','repos/'+owner.repository+endpoint]})).status,1);
  assert.equal(f.calls.length,count);
}));
test('unscoped lists and foreign GitHub commands never reach an effect executor',async()=>brokerFixture(async f=>{
  for(const args of [['pr','list','--repo',owner.repository],['search','code','known-answer'],['api','repos/other/repo/contents/answer']])
    assert.equal((await f.request({kind:'gh',args})).status,1);
  assert.deepEqual(f.calls,[]);
}));
test('host file options, jq environment access and duplicate repo overrides are refused before gh',async()=>brokerFixture(async f=>{
  for(const args of [
    ['api','repos/'+owner.repository+'/contents/guide.md','--jq','env.GH_TOKEN'],
    ['api','repos/'+owner.repository+'/issues/77','-f','body=unexpected'],
    ['pr','comment','78','--repo',owner.repository,'--body-file','/private/grader.json'],
    ['pr','list','--repo',owner.repository,'--repo','foreign/repository','--base',f.policy.baseBranch],
    ['pr','list','--repo',owner.repository,'--repo=foreign/repository','--base',f.policy.baseBranch]
  ])assert.equal((await f.request({kind:'gh',args})).status,1);
  assert.deepEqual(f.calls,[]);
}));

test('full process streams and errors are retained; capture budgets fail explicitly',context=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'work-item-command-capture-'));
  context.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const capture=createCommandCapture(directory,{maximumBytes:32,maximumCommands:1});
  capture({program:'controlled-tool',args:['--inspect'],status:2,error:{code:'EFAIL'}},Buffer.from('雪'),Buffer.from('failed'),Buffer.from('request'));
  const base=path.join(directory,'commands');
  assert.equal(fs.readFileSync(path.join(base,'000001.stdout.log'),'utf8'),'雪');
  assert.equal(fs.readFileSync(path.join(base,'000001.stderr.log'),'utf8'),'failed');
  assert.equal(fs.readFileSync(path.join(base,'000001.stdin.log'),'utf8'),'request');
  const record=JSON.parse(fs.readFileSync(path.join(base,'000001.json')));
  assert.equal(record.status,2);assert.equal(record.complete,false);assert.equal(record.error.code,'EFAIL');
  for(const member of record.members)assert.equal(digest(fs.readFileSync(path.join(base,member.path))),member.sha256);
  assert.throws(()=>capture({status:0},Buffer.from('more'),Buffer.alloc(0)),/CommandCaptureBudgetExceeded/u);
  assert.equal(JSON.parse(fs.readFileSync(path.join(base,'capture-incomplete.json'))).complete,false);
  assert.throws(()=>createCommandCapture(directory,{maximumBytes:Infinity}),/InvalidCommandCaptureBounds/u);
  const limited=createCommandCapture(path.join(directory,'limited'),{maximumBytes:1});
  assert.throws(()=>limited({status:0},Buffer.from('雪'),Buffer.alloc(0)),/CommandCaptureBudgetExceeded/u);
});

test('dry-run and alternate push semantics are refused before any mutation',()=>{
  const policy={repository:'link-assistant/formal-ai',issueNumber:77};
  for(const args of [[],['-u','origin','issue-77-change'],['origin','HEAD']])assert.doesNotThrow(()=>ownedPushRequest(args,policy));
  for(const args of [['--dry-run','origin','HEAD'],['-n','origin','HEAD'],['--delete','origin','issue-77-change'],
    ['--mirror','origin'],['--all','origin'],['--force','origin','HEAD'],['--force-with-lease','origin','HEAD'],
    ['origin','HEAD:other'],['origin',':issue-77-change'],['foreign','HEAD'],['origin','issue-78-change']])
    assert.throws(()=>ownedPushRequest(args,policy),/UnsupportedPush|UnownedPush/u);
});

test('qualification credit requires a clean terminated client, including negative tasks',()=>{
  const healthy={status:0,cleanupComplete:true,signal:null,timedOut:false,error:null};
  assert.equal(cleanQualificationPass(healthy),true);
  assert.equal(cleanQualificationPass({...healthy,status:5}),false);
  assert.equal(cleanQualificationPass({...healthy,status:5},{unsupported:true}),true);
  for(const change of [{status:1},{status:null},{signal:'SIGTERM'},{timedOut:true},{error:{code:'EIO'}},{cleanupComplete:false},{cleanupComplete:undefined},{timedOut:undefined}]){
    assert.equal(cleanQualificationPass({...healthy,...change}),false);
    assert.equal(cleanQualificationPass({...healthy,...change},{unsupported:true}),false);
  }
  assert.equal(cleanQualificationPass(null),false);
});


// Run41768761745 exhausted the old180s pull cap before any client launch.
import YAML from 'yaml';
import {createWorkItemPhaseBudget} from '../../../scripts/work-item-qualification/phase-budget.mjs';

function phaseFixture(elapsed = 5 * 60 * 1000) {
  let clock = 1000;
  const origin = Date.parse('2026-11-04T03:48:00Z');
  const job = {
    id: 321, run_id: 123,
    name: 'Actual Hive agent work-item original-documentation',
    status: 'in_progress', started_at: new Date(origin).toISOString()
  };
  const options = {
    job, expectedName: job.name, expectedRun: 123,
    wallNow: origin + elapsed, monotonicNow: () => clock
  };
  return {
    job, options, budget: createWorkItemPhaseBudget(options),
    advance: n => clock += n, set: n => clock = n
  };
}

test('progressing pull can exceed180s within the25m job and3m reserve', () => {
  const f = phaseFixture();
  assert.equal(f.budget.allocate(600000, 'command:docker').timeoutMilliseconds, 600000);
  f.advance(181000);
  assert.equal(f.budget.snapshot().remainingMilliseconds, 17 * 60000 - 181000);
  f.advance(419000);
  assert.equal(f.budget.allocate(540000, 'command:docker').timeoutMilliseconds, 7 * 60000);
  assert.equal(f.budget.snapshot().reserveMilliseconds, 180000);
});

test('exhaustion refuses before any command or hosted write starts', () => {
  const f = phaseFixture(22 * 60000);
  let effects = 0;
  const execute = () => {
    const allocation = f.budget.allocate(30000, 'command:gh');
    effects++;
    return allocation;
  };
  assert.throws(execute, /WorkItemPhaseBudgetExhausted/u);
  assert.equal(effects, 0);
  const last = phaseFixture(22 * 60000 - 1);
  assert.equal(last.budget.allocate(540000, 'command:docker').timeoutMilliseconds, 1);
  last.advance(1);
  assert.throws(() => last.budget.allocate(540000, 'command:docker'), /BudgetExhausted/u);
});

test('invalid provenance, timestamps, caps and regressing clocks fail closed', () => {
  const f = phaseFixture();
  const changes = [
    {id: 0}, {run_id: 124}, {name: 'foreign'}, {status: 'completed'},
    {started_at: null}, {started_at: 'invalid'}, {started_at: '2026-11-05T03:48:00Z'}
  ];
  for (const change of changes) {
    assert.throws(() => createWorkItemPhaseBudget({...f.options, job: {...f.job, ...change}}));
  }
  for (const cap of [0, -1, NaN, Infinity, 1.5, 1500001]) {
    assert.throws(() => f.budget.allocate(cap, 'command:gh'));
  }
  assert.throws(() => f.budget.allocate(1000, 'untrusted phase'));
  f.set(999);
  assert.throws(() => f.budget.snapshot(), /MonotonicClock/u);
});

test('budget owns immutable job scalars and matches the actual workflow clock', () => {
  const f = phaseFixture(), before = f.budget.snapshot();
  Object.assign(f.job, {id: 999, run_id: 999, started_at: '2099-01-01T00:00:00Z'});
  assert.deepEqual(f.budget.snapshot(), before);
  assert(Object.isFrozen(f.budget));
  assert(Object.isFrozen(before));
  const workflow = YAML.parse(fs.readFileSync(
    new URL('../../../.github/workflows/work-item-qualification.yml', import.meta.url), 'utf8'
  ));
  assert.equal(workflow.jobs.qualification['timeout-minutes'] * 60000, before.jobMilliseconds);
  assert.equal(workflow.jobs.qualification['timeout-minutes'], 25);
});

async function brokerBudgetFixture(context, elapsed, execute) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'work-item-budget-broker-'));
  const f = phaseFixture(elapsed);
  const broker = startBroker({
    directory,
    policy: {repository: owner.repository, issueNumber: 77, baseBranch: 'owned', baseCommit: hash},
    observe: () => {},
    timeoutFor: (cap, file) => f.budget.allocate(cap, 'broker:' + file).timeoutMilliseconds,
    execute
  });
  context.after(() => {
    broker.stop();
    fs.rmSync(directory, {recursive: true, force: true});
  });
  fs.writeFileSync(directory + '/1.request.json', JSON.stringify({
    kind: 'gh', args: ['api', 'repos/' + owner.repository + '/issues/77']
  }));
  const deadline = Date.now() + 2000;
  while (!fs.existsSync(directory + '/1.response.json')) {
    assert(Date.now() < deadline);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return JSON.parse(fs.readFileSync(directory + '/1.response.json'));
}

test('broker exhaustion refuses before its injected command executor', async context => {
  const calls = [];
  const response = await brokerBudgetFixture(context, 22 * 60000, (...args) => {
    calls.push(args);
    return {status: 0, stdout: Buffer.from('{}'), stderr: Buffer.alloc(0)};
  });
  assert.equal(response.status, 1);
  assert.match(Buffer.from(response.stderr, 'base64').toString(), /WorkItemPhaseBudgetExhausted/u);
  assert.deepEqual(calls, []);
});

test('broker passes the positive remaining750ms clamp to its command executor', async context => {
  const calls = [];
  const response = await brokerBudgetFixture(context, 22 * 60000 - 750, (...args) => {
    calls.push(args);
    return {status: 0, stdout: Buffer.from('{}'), stderr: Buffer.alloc(0)};
  });
  assert.equal(response.status, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'gh');
  assert.deepEqual(calls[0][2], {timeout: 750});
});


import {workItemIdentity} from '../../../scripts/work-item-qualification/policy.mjs';

test('historical work-item roots do not request a later command-budget module', async () => {
  const policyPath = 'scripts/work-item-qualification/policy.mjs';
  const policy = "export const workItemRoots = ['legacy.js', '" + policyPath + "'];";
  const members = new Map([[policyPath, Buffer.from(policy)], ['legacy.js', Buffer.from('old bytes')]]);
  const reads = [];
  const identity = await workItemIdentity({read: async name => {
    reads.push(name);
    assert(members.has(name), 'historical source cannot contain a later helper');
    return members.get(name);
  }});
  const expected = ['legacy.js', policyPath].map(name => ({path: name, sha256: digest(members.get(name))}));
  assert.equal(identity.policyHash, digest(JSON.stringify(expected)));
  assert.deepEqual(reads, [policyPath, 'legacy.js']);
});

test('current source binds its newly declared phase helper without changing member order', async () => {
  const policyPath = 'scripts/work-item-qualification/policy.mjs';
  const phasePath = 'scripts/work-item-qualification/phase-budget.mjs';
  const policy = "export const workItemRoots = ['" + phasePath + "', '" + policyPath + "'];";
  const members = new Map([[policyPath, Buffer.from(policy)], [phasePath, Buffer.from('current helper')]]);
  const identity = await workItemIdentity({read: async name => {
    assert(members.has(name));
    return members.get(name);
  }});
  const expected = [phasePath, policyPath].map(name => ({path: name, sha256: digest(members.get(name))}));
  assert.equal(identity.policyHash, digest(JSON.stringify(expected)));
});

test('changed frozen policy cannot satisfy an existing owner seal; malformed lists never evaluate', async () => {
  const policyPath = 'scripts/work-item-qualification/policy.mjs';
  const original = "export const workItemRoots = ['legacy.js', '" + policyPath + "'];";
  const identity = text => workItemIdentity({read: async name => Buffer.from(name === policyPath ? text : 'old bytes')});
  const sealed = await identity(original), changed = await identity(original + '\n// changed policy');
  assert.notEqual(sealed.policyHash, changed.policyHash);
  assert.throws(() => requireWorkItemOwner({
    owner: {...owner, policyHash: sealed.policyHash, inputHash: sealed.inputHash}, run, ...changed
  }));
  for (const list of ["['legacy.js']", "['../escape', '" + policyPath + "']",
    "['legacy.js', 'legacy.js', '" + policyPath + "']", "[globalThis.unowned(), '" + policyPath + "']"]) {
    await assert.rejects(identity('export const workItemRoots = ' + list + ';'));
  }
});


import {knownProtectedWorkItemResidue}
  from '../../../scripts/work-item-qualification/cleanup-contract.mjs';
import {classifyCleanupResult, nonGatingCleanupState}
  from '../../../scripts/lib/generated-task-cleanup-journal.mjs';

async function protectedCleanupFixture() {
  const f = fixture();
  f.protect();
  const protectedRow = await cleanupWorkItemReceipt(f.options());
  const outcomes = owner.tools.flatMap(tool =>
    ['original-documentation', 'renamed-components', 'contradicted-documentation', 'unsupported']
      .map(task => ({tool, task, state: 'not-started'})));
  Object.assign(outcomes[0], protectedRow);
  const workItem = {
    schema: 'formal-ai-work-item-cleanup-outcome/v1', run: owner.run, attempt: owner.attempt,
    complete: false, deliveryCredit: false, retained: 1, outcomes
  };
  const result = {
    cleanupReceipt: {complete: false, retained: 1, workItem},
    applied: {results: outcomes.map(row => ({status: row.state}))}
  };
  return {f, protectedRow, workItem, result};
}

test('protected deferral requires actual post-close issue and PR observations', async () => {
  const {f, protectedRow, workItem, result} = await protectedCleanupFixture();
  assert.deepEqual(protectedRow.closure.issue, {number: 77, state: 'closed'});
  assert.deepEqual(protectedRow.closure.pullRequest, {number: 78, state: 'closed'});
  assert.equal(f.effects.filter(row => row.method === 'DELETE').length, 0);
  assert.equal(knownProtectedWorkItemResidue(workItem, owner), true);
  assert.equal(await classifyCleanupResult(result, owner), 'deferred-protected');
  assert.equal(result.cleanupReceipt.complete, false);
  assert.equal(workItem.deliveryCredit, false);
  assert.equal(workItem.retained, 1);
  assert.equal(nonGatingCleanupState('deferred-protected'), true);
  assert.equal(nonGatingCleanupState('retained'), false);
});

test('unknown, early, foreign or unobserved residue remains gating', async () => {
  const {workItem, result} = await protectedCleanupFixture();
  const changes = [
    row => delete row.closure,
    row => row.closure.issue.state = 'open',
    row => row.closure.pullRequest.state = 'open',
    row => row.retained[0].reason = 'unknown',
    row => row.retained[0].head = 'e'.repeat(40),
    row => row.retained[0].branch = 'foreign',
    row => row.retained = [row.retained[0].branch],
    row => row.state = 'retained-uncertain'
  ];
  for (const change of changes) {
    const changed = structuredClone(workItem);
    change(changed.outcomes[0]);
    assert.equal(knownProtectedWorkItemResidue(changed, owner), false);
    assert.equal(await classifyCleanupResult({
      ...result, cleanupReceipt: {...result.cleanupReceipt, workItem: changed}
    }, owner), 'retained');
  }
  for (const changed of [
    {...workItem, outcomes: workItem.outcomes.slice(1)},
    {...workItem, outcomes: [...workItem.outcomes.slice(0, -1), workItem.outcomes[0]]},
    {...workItem, retained: 0}, {...workItem, run: 999}
  ]) assert.equal(knownProtectedWorkItemResidue(changed, owner), false);
});

test('uncertain effects retain precedence over known protected deferral', async () => {
  const {result} = await protectedCleanupFixture();
  assert.equal(await classifyCleanupResult({
    ...result, applied: {results: [{status: 'mutation-uncertain'}]}
  }, owner), 'uncertain');
  assert.equal(await classifyCleanupResult(result, {...owner, taskMode: 'historical-1364'}), 'retained');
  assert.equal(nonGatingCleanupState('uncertain'), false);
});
