import {readCheckedReleaseOperationView} from '../../../scripts/checked-release-operation-view.mjs';
// Workflow contracts are static checks; runtime and cold-build acceptance require actual CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import YAML from 'yaml';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const workflow=readFileSync(new URL('../../../.github/workflows/container-images.yml',import.meta.url),'utf8');
function job(name) {
 const start=workflow.indexOf('\n  '+name+':\n');assert(start>=0,'actual workflow job missing '+name);
 const remainder=workflow.slice(start+1),next=/\n  [a-z][a-z0-9-]*:\n/u.exec(remainder);
 return next?remainder.slice(0,next.index):remainder;
}
test('release creation calls trusted container delivery without a completion trigger',()=>{
 const events=workflow.slice(0,workflow.indexOf('\npermissions:'));
 assert.match(events,/^  workflow_call:/mu);assert.match(events,/^  release:/mu);
 assert.doesNotMatch(events,/^  workflow_run:/mu);
 const release=readCheckedReleaseOperationView().originalSource;
 const publication=release.slice(release.indexOf('  native-container-images:'),release.indexOf('  pipeline-status:'));
 assert.match(publication,/needs: \[auto-release, manual-release\]/u);
 assert.match(publication,/needs\.auto-release\.result == 'success' && needs\.auto-release\.outputs\.container-tag != ''/u);
 assert.match(publication,/needs\.manual-release\.result == 'success' && needs\.manual-release\.outputs\.container-tag != ''/u);
 assert.match(publication,/uses: \.\/\.github\/workflows\/container-images\.yml/u);
 assert.ok(publication.includes('tag: ${{ needs.auto-release.outputs.container-tag || needs.manual-release.outputs.container-tag }}'));
 const resolver=job('resolve');assert.match(resolver,/resolvePackageRelease/u);
 assert.match(resolver,/publication cannot select an arbitrary custom source/u);
 assert.match(job('source'),/native-release-trust\.mjs/u);assert.match(job('source'),/env\.NATIVE_AUTHORIZED_RELEASE_COMMIT/u);
});
test('two same-run native targets feed every full and slim architecture without a static exclusion',()=>{
 const producer=job('native');assert.match(producer,/x86_64-unknown-linux-gnu/u);assert.match(producer,/aarch64-unknown-linux-gnu/u);
 assert.match(producer,/native-release-artifact\.mjs.* write/u);assert.match(producer,/native-release-artifact\.mjs.* verify/u);
 for(const name of ['validate-images','publish-images']) {
  const section=job(name);assert.equal((section.match(/arch: amd64/gu)??[]).length,2);assert.equal((section.match(/arch: arm64/gu)??[]).length,2);
  assert.equal((section.match(/variant: full/gu)??[]).length,2);assert.equal((section.match(/variant: slim/gu)??[]).length,2);
  assert.match(section,/container-native-/u);assert.match(section,/build-container-image\.sh/u);assert.doesNotMatch(section,/exclude:/u);
 }
});
test('PR validation has no registry write while publication retains independent source authority',()=>{
 const validation=job('validate-images'),publication=job('publish-images');
 assert.match(validation,/publish == 'false'/u);assert.match(validation,/packages: read/u);assert.doesNotMatch(validation,/docker\/login-action/u);
 assert.match(publication,/publish == 'true'/u);assert.match(publication,/github\.event_name != 'pull_request'/u);assert.match(publication,/github\.ref == 'refs\/heads\/main'/u);assert.match(publication,/packages: write/u);assert.match(publication,/docker\/login-action/u);
 for(const name of ['native','validate-images','publish-images','merge']) {
  const section=job(name);assert.match(section,/github\.workflow_sha/u);assert.match(section,/protocol differs/u);
  assert.match(section,/native-release-source\.mjs.* import/u);assert.match(section,/validateSelectedSourceAuthority/u);
 }
});
test('a branch can replay only an immutable public candidate with publication disabled',t=>{
 const jobs=YAML.parse(workflow).jobs;
 const verification=jobs['verify-public-candidate'];
 assert.deepEqual(verification.permissions,{contents:'read'});
 assert.match(verification.if,/workflow_dispatch.*candidate-digest != ''/u);
 assert.match(jobs.resolve.if,/workflow_dispatch.*candidate-digest == ''/u);
 assert.match(jobs['pr-check-profile'].if,/workflow_dispatch.*candidate-digest == ''/u);
 assert.match(verification.steps.at(-1).run,/fullImageRuntimeArgs\(process\.env\.CANDIDATE_IMAGE\)/u);
 assert.ok(verification.steps.every(step=>!step.uses?.includes('login-action')));
 const directory=mkdtempSync(join(tmpdir(),'candidate-dispatch-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const target=join(directory,'github-env');
 const digest='sha256:'+'1'.repeat(64);
 const validate=(overrides={})=>{
  writeFileSync(target,'');
  return spawnSync('bash',['-c',verification.steps[0].run],{encoding:'utf8',env:{...process.env,
   GITHUB_ENV:target,GITHUB_REPOSITORY:'Link-Assistant/formal-ai',GITHUB_REF:'refs/heads/issue-1698',
   CANDIDATE_DIGEST:digest,RELEASE_MODE:'checks',PUBLISH:'false',...overrides}});
 };
 const allowed=validate();assert.equal(allowed.status,0,allowed.stderr);
 assert.equal(readFileSync(target,'utf8'),`CANDIDATE_IMAGE=ghcr.io/link-assistant/formal-ai@${digest}\n`);
 for(const overrides of [{GITHUB_REF:'refs/heads/main'},{GITHUB_REF:'refs/tags/v1.0.0'},{RELEASE_MODE:'publication'},{PUBLISH:'true'},{CANDIDATE_DIGEST:'latest'},{CANDIDATE_DIGEST:`${digest}\nEXTRA=true`}]) {
  const denied=validate(overrides);assert.equal(denied.status,1,denied.stdout+denied.stderr);
  assert.equal(readFileSync(target,'utf8'),'');
 }
});
test('full source compilation has an independent path and every job keeps the required deadline',()=>{
 const independent=job('independent-full');assert.match(independent,/test ! -e rust\/target\/release\/formal-ai/u);
 assert.match(independent,/BINARY_SOURCE=compile/u);assert.match(independent,/verify-formal-ai-dind/u);
 assert.doesNotMatch(independent,/container-native-/u);assert.match(independent,/ubuntu-24\.04-arm/u);
 const caps=[...workflow.matchAll(/timeout-minutes: (\d+)/gu)].map(match=>Number(match[1]));
 assert(caps.length>=7);assert(caps.every(cap=>cap<=30));
 assert.match(job('merge'),/container-image-published-/u);assert.match(job('merge'),/container-image-receipt\.mjs.* merge/u);
 assert.doesNotMatch(workflow,/--amend/u);assert.doesNotMatch(workflow,/setup-qemu/u);
});

test('the release pipeline waits for native publication only after actual successful release creation',()=>{
 const release=readCheckedReleaseOperationView().originalSource;
 assert.equal((release.match(/id: create-release/gu)??[]).length,2);
 assert.equal((release.match(/container-tag:.*steps\.create-release\.outcome == 'success'/gu)??[]).length,2);
 assert.match(release,/native-container-images:\n[\s\S]*needs: \[auto-release, manual-release\]/u);
 assert.match(release,/uses: \.\/\.github\/workflows\/container-images\.yml/u);
 assert.match(release,/auto-release, manual-release, native-container-images,/u);
});

test('implicit builder removal is disabled only for disposable hosted runner jobs',()=>{
 const parsed=YAML.parse(workflow),allowed=new Set(['ubuntu-latest','ubuntu-24.04','ubuntu-24.04-arm']);
 const selected=Object.entries(parsed.jobs).filter(([,job])=>job.steps?.some(step=>step.uses==='docker/setup-buildx-action@v4'));
 assert(selected.length>0);
 for(const [name,job]of selected){
  const runners=job['runs-on']==='${{ matrix.runner }}'?job.strategy.matrix.include.map(row=>row.runner):[job['runs-on']];
  assert(runners.length>0&&runners.every(runner=>allowed.has(runner)),name+' requires disposable hosted runners');
  for(const step of job.steps.filter(step=>step.uses==='docker/setup-buildx-action@v4'))assert.equal(step.with?.cleanup,false,name);
 }
 const independent=parsed.jobs['independent-full'];
 const upload=independent.steps.find(step=>step.uses==='actions/upload-artifact@v7');
 assert.equal(upload.if,'always()');assert.equal(upload.with['if-no-files-found'],'error');
 for(const file of ['standalone-build.log','standalone-runtime.log'])assert(upload.with.path.split('\n').includes(file));
 const compile=independent.steps.find(step=>step.name==='Compile the full image independently on each native architecture');
 assert.equal(compile['timeout-minutes'],25);assert(compile.run.includes('2>&1 | tee standalone-runtime.log'));
});
