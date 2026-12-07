// Real small Git fixtures and byte-mutated executable receipts; no native compilation.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {sealSource,importSource,importOfflineSource,nativeInputIdentity,SOURCE_FILE,exportSourceHistory,restoreSourceHistory} from '../../../scripts/native-release-source.mjs';
import {expectedIdentity,writeExecutableReceipt,verifyExecutableReceipt,verifyArchivedExecutable,NATIVE_TARGETS,RECEIPT_FILE} from '../../../scripts/native-release-artifact.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const metadata={workspace_members:['formal'],packages:[{id:'formal',name:'formal-ai',version:'1.2.3',features:{default:['meta-language','doublets-native']},targets:[{name:'formal-ai',kind:['bin']}]}]};
const compiler=(host='x86_64-unknown-linux-gnu')=>'rustc 1.90.0\ncommit-hash: '+'a'.repeat(40)+'\nhost: '+host+'\nrelease: 1.90.0\n';
function fixture(context) {
 const root=mkdtempSync(join(tmpdir(),'native-release-contract-'));context.after(()=>rmSync(root,{recursive:true,force:true}));
 const repo=join(root,'repo');mkdirSync(repo);git(repo,'init','--initial-branch=main');git(repo,'config','user.name','Fixture');git(repo,'config','user.email','fixture@example.invalid');git(repo,'config','core.autocrlf','false');
 mkdirSync(join(repo,'rust/src'),{recursive:true});writeFileSync(join(repo,'rust/Cargo.toml'),'[package]\nname="formal-ai"\nversion="1.2.3"\n');writeFileSync(join(repo,'rust/Cargo.lock'),'version = 4\n');writeFileSync(join(repo,'rust/src/main.rs'),'fn main() {}\n');
 git(repo,'add','.');git(repo,'commit','-m','base');
 const original=git(repo,'rev-parse','HEAD');git(repo,'checkout','-b','pr');
 writeFileSync(join(repo,'rust/src/main.rs'),'fn main() { println!("PR"); }\n');git(repo,'add','.');git(repo,'commit','-m','pull request');
 const head=git(repo,'rev-parse','HEAD');git(repo,'checkout','main');writeFileSync(join(repo,'README.md'),'new base\n');git(repo,'add','.');git(repo,'commit','-m','fresh base');
 const base=git(repo,'rev-parse','HEAD');git(repo,'checkout','pr');
 const consumer=join(root,'consumer');git(root,'clone','-c','core.autocrlf=false','--no-hardlinks',repo,consumer);
 git(repo,'merge',base,'--no-edit');const selected=git(repo,'rev-parse','HEAD');
 const packet=join(root,'source');mkdirSync(packet);
 const sealed=sealSource(repo,packet,{head,base,run:'42',metadata,compiler:compiler()});
 return {root,repo,consumer,packet,sealed,head,base,selected,original};
}

test('one fresh merge imports through a minimal bundle with exact source/tree/input validation',context=>{
 const f=fixture(context);
 assert.notEqual(f.selected,f.head);assert.ok(f.sealed.record.bundle.bytes>0);
 assert.throws(()=>git(f.consumer,'cat-file','-e',f.selected+'^{commit}'));
 const record=importSource(f.consumer,f.packet,{head:f.head,run:'42',selectionSha:f.sealed.sha256});
 assert.equal(git(f.consumer,'rev-parse','HEAD'),f.selected);assert.equal(record.source_tree,git(f.repo,'rev-parse','HEAD^{tree}'));
 assert.deepEqual(record.root_default_features,['doublets-native','meta-language']);
 assert.equal(nativeInputIdentity(f.consumer).sha256,record.native_inputs_sha256);
});

test('selection refuses wrong run/head, altered JSON and damaged merge-bundle bytes',context=>{
 const f=fixture(context), options={head:f.head,run:'42',selectionSha:f.sealed.sha256};
 for(const change of [{head:f.base},{run:'43'},{selectionSha:'0'.repeat(64)}])assert.throws(()=>importSource(f.consumer,f.packet,{...options,...change}));
 const bundle=join(f.packet,'source.bundle'),old=readFileSync(bundle);writeFileSync(bundle,Buffer.concat([old,Buffer.from('altered')]));
 assert.throws(()=>importSource(f.consumer,f.packet,options));
});

test('tag selection has no synthetic bundle and refuses uncommitted compilation inputs',context=>{
 const f=fixture(context);git(f.repo,'tag','v1.2.3');
 const destination=join(f.root,'tag-source');mkdirSync(destination);
 const tag=sealSource(f.repo,destination,{head:f.selected,tag:'v1.2.3',run:'42',metadata,compiler:compiler()});
 assert.equal(tag.record.bundle,null);assert.equal(tag.record.release_tag,'v1.2.3');
 writeFileSync(join(f.repo,'rust/src/main.rs'),'uncommitted source');
 assert.throws(()=>nativeInputIdentity(f.repo),/uncommitted native compilation input/u);
});

test('a stable offline consumer replays the producer authorization when GitHub is unavailable',context=>{
 const f=fixture(context),tag='v1.2.3';
 git(f.repo,'tag','-a',tag,f.original,'-m','published stable version');
 git(f.repo,'checkout','--detach',f.original);
 const packet=join(f.root,'stable');mkdirSync(packet);
 const sealed=sealSource(f.repo,packet,{head:f.original,tag,run:'42',metadata,compiler:compiler()});
 const authority={tag,releaseCommit:f.original,defaultCommit:f.base};
 exportSourceHistory(f.repo,packet,packet,{authority});
 const preload=join(f.root,'no-github.mjs');
 writeFileSync(preload,`import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const original=cp.execFileSync;
cp.execFileSync=(command,args,options)=>{
 if(command==='gh') throw Object.assign(new Error('GitHub API unavailable'),{code:'ETIMEDOUT',signal:'SIGKILL'});
 return original(command,args,options);
};
syncBuiltinESMExports();
`);
 const script=fileURLToPath(new URL('../../../scripts/native-release-source.mjs',import.meta.url));
 for(const [name,overrides,success] of [
  ['authorized',{},true],
  ['wrong-default',{defaultCommit:f.selected},false],
  ['wrong-tag',{tag:'v1.2.4'},false],
  ['missing',{releaseCommit:''},false],
 ]){
  const cwd=join(f.root,name);mkdirSync(cwd);
  const result=spawnSync(process.execPath,['--import',preload,script,'import-offline',packet],{
   cwd,encoding:'utf8',timeout:15000,maxBuffer:1048576,
   env:{...process.env,GITHUB_RUN_ID:'42',NATIVE_REPOSITORY:'fixture/repository',NATIVE_RELEASE_EVENT:'release',
    NATIVE_SELECTED_HEAD:f.original,NATIVE_SELECTION_SHA256:sealed.sha256,
    NATIVE_SOURCE_AUTHORITY:JSON.stringify({...authority,...overrides})},
  });
  assert.ifError(result.error);
  assert.equal(result.status===0,success,name+'\n'+result.stderr);
  if(success)assert.equal(git(cwd,'rev-parse','refs/tags/'+tag+'^{commit}'),f.original);
 }
});

test('exact native executable receipt rejects every independent build-contract mismatch',context=>{
 const f=fixture(context),target=Object.keys(NATIVE_TARGETS).find(t=>NATIVE_TARGETS[t].platform===process.platform&&NATIVE_TARGETS[t].architecture===process.arch);
 assert.ok(target,'test host requires an actual supported native target');
 const identity=expectedIdentity(f.sealed.record,target,f.sealed.sha256,'42'),directory=join(f.root,'binary');mkdirSync(directory);
 const binary=join(directory,identity.platform==='win32'?'formal-ai.exe':'formal-ai');writeFileSync(binary,'actual executable bytes\n');
 writeExecutableReceipt(directory,identity,binary,{compiler:compiler(identity.host),environment:{RUSTFLAGS:'-Dwarnings'},job:'native',attempt:'1'});
 assert.equal(verifyExecutableReceipt(directory,identity).binary,binary);
 for(const field of ['source_commit','source_tree','cargo_lock_sha256','native_inputs_sha256','target','profile','requested_features','rust_flags','compiler_release','compiler_commit','source_selection_sha256','producer_run']) {
  assert.throws(()=>verifyExecutableReceipt(directory,{...identity,[field]:'mismatched'}),field);
 }
 assert.throws(()=>verifyExecutableReceipt(directory,{...identity,root_default_features:[]}));
 writeFileSync(binary,'corrupt executable bytes\n');assert.throws(()=>verifyExecutableReceipt(directory,identity));
});

test('producer refuses unexpected flags, compiler, host or feature policy before recording success',context=>{
 const f=fixture(context),target=Object.keys(NATIVE_TARGETS).find(t=>NATIVE_TARGETS[t].platform===process.platform&&NATIVE_TARGETS[t].architecture===process.arch);
 const identity=expectedIdentity(f.sealed.record,target,f.sealed.sha256,'42'),directory=join(f.root,'binary');mkdirSync(directory);const binary=join(directory,'input');writeFileSync(binary,'bytes');
 const options={compiler:compiler(identity.host),environment:{RUSTFLAGS:'-Dwarnings'},job:'native',attempt:'1'};
 for(const environment of [{RUSTFLAGS:''},{RUSTFLAGS:'-Dwarnings',CARGO_ENCODED_RUSTFLAGS:'different'},{RUSTFLAGS:'-Dwarnings',CARGO_PROFILE_RELEASE_LTO:'true'}])assert.throws(()=>writeExecutableReceipt(directory,identity,binary,{...options,environment}));
 assert.throws(()=>writeExecutableReceipt(directory,identity,binary,{...options,compiler:compiler('wrong-host')}));
 assert.throws(()=>expectedIdentity({...f.sealed.record,requested_features:'all'},target,f.sealed.sha256,'42'));
 assert.throws(()=>expectedIdentity(f.sealed.record,'unknown',f.sealed.sha256,'42'));
});

test('altered compiler provenance, extra artifact files and a substituted executable name refuse',context=>{
 const f=fixture(context),target=Object.keys(NATIVE_TARGETS).find(t=>NATIVE_TARGETS[t].platform===process.platform&&NATIVE_TARGETS[t].architecture===process.arch);
 const identity=expectedIdentity(f.sealed.record,target,f.sealed.sha256,'42'),directory=join(f.root,'binary');mkdirSync(directory);const binary=join(directory,identity.platform==='win32'?'formal-ai.exe':'formal-ai');writeFileSync(binary,'bytes');
 const receipt=writeExecutableReceipt(directory,identity,binary,{compiler:compiler(identity.host),environment:{RUSTFLAGS:'-Dwarnings'},job:'native',attempt:'1'});
 const file=join(directory,RECEIPT_FILE);writeFileSync(file,JSON.stringify({...receipt,producer:{...receipt.producer,compiler:compiler('wrong-host')}}));assert.throws(()=>verifyExecutableReceipt(directory,identity));
 writeFileSync(file,JSON.stringify({...receipt,executable:{...receipt.executable,name:'another'}}));assert.throws(()=>verifyExecutableReceipt(directory,identity));
 writeFileSync(file,JSON.stringify(receipt));writeFileSync(join(directory,'unexpected'),'extra');assert.throws(()=>verifyExecutableReceipt(directory,identity));
});

test('ignored physical build inputs refuse before sealing any native source identity',context=>{
 const f=fixture(context), initial=nativeInputIdentity(f.repo);
 writeFileSync(join(f.repo,'.gitignore'),'rust/src/ignored.rs\n.cargo/\nrust/.cargo/\n');
 git(f.repo,'add','.gitignore');git(f.repo,'commit','-m','ignore fixture outputs');
 const paths=['rust/src/ignored.rs',
  '.cargo/config.toml','rust/.cargo/config.toml'];
 for(const path of paths) {
  const parts=path.split('/');parts.pop();
  mkdirSync(join(f.repo,...parts),{recursive:true});
  writeFileSync(join(f.repo,path),'unrecorded compiler input\n');
  assert.throws(()=>nativeInputIdentity(f.repo),/untracked native compilation input/u,path);
  rmSync(join(f.repo,path));
  assert.equal(nativeInputIdentity(f.repo).sha256,initial.sha256);
 }
});

test('tracked Cargo configuration bind source identity and refuse dirty bytes',context=>{
 const f=fixture(context), initial=nativeInputIdentity(f.repo);
 for(const path of ['.cargo/config.toml','rust/.cargo/config.toml']) {
  const parts=path.split('/');parts.pop();
  mkdirSync(join(f.repo,...parts),{recursive:true});
  writeFileSync(join(f.repo,path),'tracked compiler input\n');
  git(f.repo,'add',path);git(f.repo,'commit','-m','record build input');
  const next=nativeInputIdentity(f.repo);
  assert.notEqual(next.sha256,initial.sha256);
  writeFileSync(join(f.repo,path),'altered compiler input\n');
  assert.throws(()=>nativeInputIdentity(f.repo),/uncommitted native compilation input/u);
  git(f.repo,'-c','core.autocrlf=false','checkout-index','--all','--force');
 }
});

test('extracted archives preserve the verified executable name, length and SHA',context=>{
 const f=fixture(context);
 const target=Object.keys(NATIVE_TARGETS).find(t=>
  NATIVE_TARGETS[t].platform===process.platform&&NATIVE_TARGETS[t].architecture===process.arch);
 const identity=expectedIdentity(f.sealed.record,target,f.sealed.sha256,'42');
 const directory=join(f.root,'binary');mkdirSync(directory);
 const name=identity.platform==='win32'?'formal-ai.exe':'formal-ai';
 const binary=join(directory,name);writeFileSync(binary,'actual producer executable bytes\n');
 const receipt=writeExecutableReceipt(directory,identity,binary,{
  compiler:compiler(identity.host),environment:{RUSTFLAGS:'-Dwarnings'},job:'native',attempt:'1',
 });
 const extracted=join(f.root,'extracted');mkdirSync(extracted);
 const archiveBinary=join(extracted,name);cpSync(binary,archiveBinary);
 assert.equal(verifyArchivedExecutable(archiveBinary,receipt),archiveBinary);
 const wrongName=join(extracted,'substituted');cpSync(binary,wrongName);
 assert.throws(()=>verifyArchivedExecutable(wrongName,receipt));
 writeFileSync(archiveBinary,'different payload with changed bytes\n');
 assert.throws(()=>verifyArchivedExecutable(archiveBinary,receipt));
 writeFileSync(archiveBinary,'');
 assert.throws(()=>verifyArchivedExecutable(archiveBinary,receipt));
});


test('same-run full history restores every source byte and native input with the original remote gone',context=>{
 const f=fixture(context),options={head:f.head,run:'42',selectionSha:f.sealed.sha256,repository:'fixture/source'};
 const files=git(f.repo,'ls-files','-z').split('\0').filter(Boolean).map(name=>[name,readFileSync(join(f.repo,name))]);
 const history=exportSourceHistory(f.repo,f.packet);
 assert.equal(history.sourceCommit,f.selected);assert(history.bytes>0);
 rmSync(f.repo,{recursive:true,force:true});rmSync(f.consumer,{recursive:true,force:true});
 const destination=join(f.root,'offline');mkdirSync(destination);
 // The Windows ARM failure timed out in checkout. Trace the real Git operations
 // to prevent another complete checkout-index pass after the offline restore.
 const trace=join(f.root,'git-events.json'),previous=process.env.GIT_TRACE2_EVENT;
 let imported;
 try{process.env.GIT_TRACE2_EVENT=trace;imported=importOfflineSource(destination,f.packet,options);}
 finally{if(previous===undefined)delete process.env.GIT_TRACE2_EVENT;else process.env.GIT_TRACE2_EVENT=previous;}
 const commands=readFileSync(trace,'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(event=>event.event==='start').map(event=>event.argv.slice(1));
 assert.deepEqual(commands.filter(args=>args[0]==='checkout'),[['checkout','--detach',f.selected]]);
 assert.equal(commands.some(args=>args[0]==='checkout-index'),false);
 assert.equal(git(destination,'config','checkout.workers'),'4');
 git(destination,'remote','remove','origin');
 assert.equal(imported.source_commit,f.selected);assert.equal(git(destination,'rev-parse','--is-shallow-repository'),'false');
 assert.throws(()=>git(destination,'config','--get','remote.origin.promisor'));
 for(const [name,bytes]of files)assert.deepEqual(readFileSync(join(destination,name)),bytes,name);
 assert.equal(nativeInputIdentity(destination).sha256,f.sealed.record.native_inputs_sha256);
 for(const parent of [f.head,f.base])assert.equal(git(destination,'merge-base',f.selected,parent),parent);
 assert.throws(()=>restoreSourceHistory(destination,f.packet,options),/fresh workspace/);
});

test('single-checkout offline import still refuses mismatched actual input and lock bytes',context=>{
 const f=fixture(context);exportSourceHistory(f.repo,f.packet);
 const original=JSON.parse(readFileSync(join(f.packet,SOURCE_FILE))),history=JSON.parse(readFileSync(join(f.packet,'source-history.json')));
 for(const field of ['native_inputs_sha256','cargo_lock_sha256']){
  const record=structuredClone(original);record[field]='0'.repeat(64);
  const bytes=Buffer.from(JSON.stringify(record)+'\n'),selectionSha=hash(bytes);
  writeFileSync(join(f.packet,SOURCE_FILE),bytes);
  writeFileSync(join(f.packet,'source-history.json'),JSON.stringify({...history,selectionSha256:selectionSha})+'\n');
  const destination=join(f.root,field);mkdirSync(destination);
  assert.throws(()=>importOfflineSource(destination,f.packet,{head:f.head,run:'42',selectionSha,repository:'fixture/source'}));
 }
});

test('offline import validates the declared synthetic bundle even when complete history already contains its commit',context=>{
 const f=fixture(context);exportSourceHistory(f.repo,f.packet);
 const file=join(f.packet,'source.bundle');writeFileSync(file,Buffer.concat([readFileSync(file),Buffer.from('changed')]));
 const destination=join(f.root,'bad-selected-bundle');mkdirSync(destination);
 assert.throws(()=>importOfflineSource(destination,f.packet,{head:f.head,run:'42',selectionSha:f.sealed.sha256,repository:'fixture/source'}));
});

test('offline history refuses changed run, head, selection and bundle before initializing a repository',context=>{
 const f=fixture(context),options={head:f.head,run:'42',selectionSha:f.sealed.sha256,repository:'fixture/source'};
 exportSourceHistory(f.repo,f.packet);
 for(const [index,change]of [{run:'43'},{head:f.base},{selectionSha:'0'.repeat(64)}].entries()){
  const destination=join(f.root,'refused-'+index);mkdirSync(destination);
  assert.throws(()=>restoreSourceHistory(destination,f.packet,{...options,...change}));
  assert.throws(()=>git(destination,'rev-parse','--git-dir'));
 }
 const file=join(f.packet,'source-history.bundle');writeFileSync(file,Buffer.concat([readFileSync(file),Buffer.from('changed')]));
 const destination=join(f.root,'damaged');mkdirSync(destination);
 assert.throws(()=>restoreSourceHistory(destination,f.packet,options));assert.throws(()=>git(destination,'rev-parse','--git-dir'));
});


test('large history is a separate transport artifact and does not alter compact source-selection custody',context=>{
 const f=fixture(context),before=readFileSync(join(f.packet,SOURCE_FILE)),destination=join(f.root,'history-only');
 exportSourceHistory(f.repo,f.packet,destination);
 assert.deepEqual(readFileSync(join(f.packet,SOURCE_FILE)),before);
 assert.throws(()=>readFileSync(join(f.packet,'source-history.bundle')));
 assert.throws(()=>readFileSync(join(destination,SOURCE_FILE)));
 assert(readFileSync(join(destination,'source-history.bundle')).length>0);
});
