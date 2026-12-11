// Captured from the triggering workflow before any selected-source checkout.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readGithubJson} from './resolve-package-release.mjs';
const git=(cwd,args)=>execFileSync('git',args,{cwd,encoding:'utf8',timeout:30000}).trim();
const stableTag=/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;
const commit=value=>assert.match(value,/^[a-f0-9]{40}$/u);
export function validatePublishedStableSource(cwd,{tag,release,defaultCommit,releaseCommit}) {
 assert.match(tag,stableTag,'only an exact stable semver tag can authorize a release source');
 assert.equal(release.tag_name,tag);assert.equal(release.draft,false);assert.equal(release.prerelease,false);
 assert.ok(typeof release.published_at==='string'&&Number.isFinite(Date.parse(release.published_at)));
 commit(defaultCommit);commit(releaseCommit);
 assert.equal(git(cwd,['rev-parse','refs/tags/'+tag+'^{commit}']),releaseCommit,'release API commit and fetched tag must agree');
 execFileSync('git',['merge-base','--is-ancestor',releaseCommit,defaultCommit],{cwd,stdio:'inherit',timeout:30000,killSignal:'SIGKILL'});
 return {tag,releaseCommit,defaultCommit};
}
export function authorizePublishedStableSource(cwd,{tag,repository}) {
 assert.match(tag,stableTag);assert.match(repository,/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u);
 // Each authorization owns one bounded, monotonic metadata deadline.
 const now=()=>Math.floor(performance.now());
 const deadlineMilliseconds=now()+90000;
 const api=path=>{
  const started=now();
  try {
   return readGithubJson('repos/'+repository+(path?'/'+path:''),{
    hostname:'github.com',timeout:20000,maxBuffer:1024*1024,
    retryTimeouts:true,deadlineMilliseconds,now
   });
  } finally {
   if(process.env.FORMAL_AI_CI_VERBOSE==='true')
    console.error(JSON.stringify({operation:'native-release-metadata',path,elapsedMilliseconds:now()-started}));
  }
 };
 const release=api('releases/tags/'+encodeURIComponent(tag));
 const branch=api('').default_branch;assert.ok(typeof branch==='string'&&branch.length>0);
 const defaultCommit=api('commits/'+encodeURIComponent(branch)).sha;
 const releaseCommit=api('commits/'+encodeURIComponent(tag)).sha;
 commit(defaultCommit);commit(releaseCommit);
 // A depth-one protocol checkout can retain a shallow boundary even after the tag is fetched.
 const history=git(cwd,['rev-parse','--is-shallow-repository'])==='true'?['--unshallow']:[];
 if(history.length)console.error('Completing shallow release history: tag='+tag+' release='+releaseCommit+' default='+defaultCommit);
 // Selected-source checkouts are detached and may have no named local refs.
 // Advertise their verified history explicitly instead of downloading it again.
 execFileSync('git',['fetch','--progress','--no-tags','--negotiation-tip=HEAD',...history,'origin','refs/tags/'+tag+':refs/tags/'+tag,defaultCommit],{cwd,stdio:'inherit',timeout:240000,killSignal:'SIGKILL'});
 return validatePublishedStableSource(cwd,{tag,release,defaultCommit,releaseCommit});
}

/** Only the workflow's authorization outputs may supply offline publication authority. */
export function workflowReleaseAuthority(value) {
 assert.ok(value,'workflow must provide its authorized stable release source');
 const {tag,releaseCommit,defaultCommit}=JSON.parse(value);
 assert.match(tag,stableTag,'workflow must provide its authorized stable release tag');
 commit(releaseCommit);commit(defaultCommit);
 return {tag,releaseCommit,defaultCommit};
}

/** Event authority is independent of the downloaded same-run source receipt. */
export function validateSelectedSourceAuthority(cwd,record,{event,authority=null,purpose=event==='pull_request'?'validation':'publication'}) {
 assert.ok(['pull_request','release','workflow_run','workflow_dispatch'].includes(event),'unrecognized release event');
 assert.ok(['validation','publication'].includes(purpose),'unrecognized source purpose');
 if(purpose==='validation') {
  assert.ok(['pull_request','workflow_dispatch'].includes(event),'read-only validation requires an actual PR or explicit dispatch');
  assert.equal(authority,null,'read-only validation cannot acquire publication authority');
  assert.equal(record.release_tag,null,'read-only validation cannot acquire stable publication authority');
  commit(record.selected_head);commit(record.pinned_base);
  for(const prerequisite of [record.selected_head,record.pinned_base])
   execFileSync('git',['merge-base','--is-ancestor',prerequisite,record.source_commit],{cwd,stdio:'pipe',timeout:30000});
 } else {
  assert.notEqual(event,'pull_request','PR cannot publish a stable release');
  assert.ok(authority,'independent published-release authority required');
  assert.match(authority.tag,stableTag);commit(authority.releaseCommit);commit(authority.defaultCommit);
  assert.equal(record.release_tag,authority.tag);
  assert.equal(record.package_version,authority.tag.slice(1),'actual package version must match published tag');
  assert.equal(record.source_commit,authority.releaseCommit);
  assert.equal(record.selected_head,authority.releaseCommit);
  assert.equal(record.bundle,null,'stable release cannot substitute a synthetic bundle');
  assert.equal(git(cwd,['rev-parse','refs/tags/'+authority.tag+'^{commit}']),authority.releaseCommit);
  execFileSync('git',['merge-base','--is-ancestor',record.source_commit,authority.defaultCommit],{cwd,stdio:'pipe',timeout:30000});
 }
 return record;
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
 const result=authorizePublishedStableSource(process.cwd(),{tag:process.env.NATIVE_RELEASE_TAG,repository:process.env.NATIVE_REPOSITORY});
 assert.ok(process.env.GITHUB_ENV,'workflow environment receipt required');
 const authorization=JSON.stringify(result);
 writeFileSync(process.env.GITHUB_ENV,
  'NATIVE_AUTHORIZED_RELEASE_COMMIT='+result.releaseCommit+'\nNATIVE_AUTHORIZED_DEFAULT_COMMIT='+result.defaultCommit+'\n',{flag:'a'});
 if(process.env.GITHUB_OUTPUT)writeFileSync(process.env.GITHUB_OUTPUT,'authority='+authorization+'\n',{flag:'a'});
 console.log(authorization);
}
