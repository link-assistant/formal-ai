import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {boundedCommand} from '../../../js/server/bounded-command.mjs';
import {nativeCompileInput} from '../../../scripts/ci-pull-request-admission.mjs';
const YAML=createRequire(import.meta.url)('yaml');
const root=fileURLToPath(new URL('../../../',import.meta.url));
function fixture(t){
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'formal-node-headers-')));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const prefix=path.join(home,'installed-node'),bin=path.join(prefix,'bin');
 const include=path.join(prefix,'include','node');
 fs.mkdirSync(bin,{recursive:true});fs.mkdirSync(include,{recursive:true});
 for(const name of ['node.h','config.gypi'])fs.writeFileSync(path.join(include,name),'installed header fixture\n');
 const header=version=>version.split('.').map((part,index)=>'#define NODE_'+['MAJOR','MINOR','PATCH'][index]+'_VERSION '+part).join('\n')+'\n';
 fs.writeFileSync(path.join(include,'node_version.h'),header(process.versions.node));
 const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
 const bootstrap='process.execPath=process.env.FAKE_NODE_EXEC;process.argv=["node",...process.argv.slice(1)];require("node:vm").runInThisContext(require("node:fs").readFileSync(0,"utf8"));';
 fs.writeFileSync(path.join(bin,'node'),'#!/bin/sh\nexec '+quote(process.execPath)+' --eval '+quote(bootstrap)+' "$@"\n');
 fs.chmodSync(path.join(bin,'node'),0o700);
 const npm=`#!${process.execPath}
const fs=require('node:fs');const args=process.argv.slice(2);
if(args.includes('--version')){console.log('11.9.0');process.exit(0);}
fs.appendFileSync(process.env.CALL_LOG,JSON.stringify({args,cwd:process.cwd(),nodedir:process.env.npm_package_config_node_gyp_nodedir,legacy:process.env.npm_config_nodedir,uppercase:process.env.NPM_PACKAGE_CONFIG_NODE_GYP_NODEDIR,gypLoglevel:process.env.npm_package_config_node_gyp_loglevel})+'\\n');
if(args.includes('config')){console.log(process.env.FAKE_CONFIG||'{}');process.exit(0);}
process.stderr.write(process.env.FAKE_DIAGNOSTIC||'');console.log('added 1 package');process.exit(Number(process.env.FAKE_STATUS||0));
`;
 fs.writeFileSync(path.join(bin,'npm'),npm);fs.chmodSync(path.join(bin,'npm'),0o700);
 return {home,prefix,include,bin,header,log:path.join(home,'calls')};
}
async function run(f,environment={}){
 const env={...process.env,PATH:f.bin+path.delimiter+process.env.PATH,CALL_LOG:f.log,FAKE_NODE_EXEC:path.join(f.bin,'node'),...environment};
 for(const key of Object.keys(env))if(/^npm_(?:config_|package_config_node_gyp_)(?:nodedir|target|runtime|dist_url|devdir)$/iu.test(key)&&!Object.hasOwn(environment,key))delete env[key];
 const result=await boundedCommand('/bin/bash',[path.join(root,'scripts/install-node-dependencies.sh'),f.home],{cwd:f.home,env,timeout:5000,maxBuffer:262144});
 assert.equal(result.error,undefined);assert.equal(result.cleanup_complete,true);
 const calls=fs.existsSync(f.log)?fs.readFileSync(f.log,'utf8').trim().split('\n').map(JSON.parse):[];
 return {result,calls,install:calls.find(call=>call.args.includes('install')||call.args.includes('ci'))};
}
test('ordinary installs retain original arguments without reading or selecting headers',async t=>{
 const f=fixture(t),{result,calls,install}=await run(f);
 assert.equal(result.status,0);assert.equal(calls.length,1);
 assert.deepEqual(install.args,['--prefix',f.home,'install','--no-audit','--no-fund']);
 assert.equal(install.nodedir,undefined);assert.equal(install.legacy,undefined);
 assert.equal(install.gypLoglevel,undefined);
});
test('verbose packaging shows the native build phase when npm fails',async t=>{
 const f=fixture(t),{result,install}=await run(f,{
  INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',
  INSTALL_NODE_DEPENDENCIES_VERBOSE:'1',
  FAKE_DIAGNOSTIC:'npm error gyp verb created devDir\nnpm error gyp ERR! Completion callback never invoked!\n',
  FAKE_STATUS:'6',
 });
 assert.equal(install.gypLoglevel,'verbose');
 assert.equal(install.nodedir,f.prefix);
 assert.equal(result.status,1);
 assert.match(result.stderr.toString(),/gyp verb created devDir/u);
 assert.match(result.stderr.toString(),/Completion callback never invoked/u);
});
test('both VS Code builds reuse headers and keep their npm diagnostics',async t=>{
 const workflow=YAML.parse(fs.readFileSync(path.join(root,'.github/workflows/publish-vscode.yml'),'utf8'));
 const steps=workflow.jobs.publish.steps;
 const step=steps.find(step=>step.name==='Install locked VS Code package dependencies');
 assert.ok(step);
 const f=fixture(t);
 const installer=path.join(f.home,'workflow-owned-installer.sh');
 fs.copyFileSync(path.join(root,'scripts/install-node-dependencies.sh'),installer);
 fs.mkdirSync(path.join(f.home,'vscode'));
 for(const tag of ['','v0.359.5']){
  const result=await boundedCommand('/bin/bash',['-e','-o','pipefail','-c',step.run],{
   cwd:f.home,timeout:5000,maxBuffer:262144,
   env:{...process.env,PATH:f.bin+path.delimiter+process.env.PATH,CALL_LOG:f.log,FAKE_NODE_EXEC:path.join(f.bin,'node'),
    INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG:tag,FORMAL_AI_VSCODE_INSTALLER:installer,
    INSTALL_NODE_DEPENDENCIES_MODE:step.env.INSTALL_NODE_DEPENDENCIES_MODE,
    INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:step.env.INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS,
    FAKE_DIAGNOSTIC:tag===''?'npm warn deprecated glob@7.2.3: reviewed upstream warning\n'
      :'npm warn deprecated node-domexception@1.0.0: use the platform implementation\n'},
  });
  assert.equal(result.status,0,result.stderr.toString());
  if(tag===''){
   assert.match(result.stdout.toString(),/::notice title=archiver\/electron-builder upstream deprecation::/);
   assert.equal(result.stderr.toString(),'');
  }else assert.match(result.stderr.toString(),/npm warn deprecated node-domexception/);
 }
 const calls=fs.readFileSync(f.log,'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(calls.filter(call=>call.args.includes('ci')).map(call=>call.nodedir),[f.prefix,f.prefix]);
 assert.deepEqual(calls.filter(call=>!call.args.includes('config')).map(call=>call.args),[
  ['--prefix','vscode','ci','--no-audit','--no-fund'],
  ['ci','--prefix','vscode','--no-audit','--no-fund'],
 ]);
 const capture=steps.findIndex(step=>step.run?.includes('cp scripts/install-node-dependencies.sh'));
 assert(capture>=0 && capture<steps.findIndex(step=>step.name==='Select the resolved release tag'));
 assert.equal(step.env.INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG,'${{ needs.resolve.outputs.tag }}');
 assert.equal(step.env.INSTALL_NODE_DEPENDENCIES_MODE,'ci');
 const failed=await boundedCommand('/bin/bash',['-e','-o','pipefail','-c',step.run],{
  cwd:f.home,timeout:5000,maxBuffer:262144,
  env:{...process.env,PATH:f.bin+path.delimiter+process.env.PATH,CALL_LOG:f.log,FAKE_NODE_EXEC:path.join(f.bin,'node'),
   INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG:'v0.359.5',FORMAL_AI_VSCODE_INSTALLER:installer,
   INSTALL_NODE_DEPENDENCIES_MODE:'ci',INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',
   FAKE_DIAGNOSTIC:'npm error genuine failure\n',FAKE_STATUS:'17'},
 });
 assert.equal(failed.status,17);
 assert.match(failed.stderr.toString(),/npm error genuine failure/u);
});
test('authoritative VS Code publication reuses headers while installing the attested source lock',async t=>{
 const workflow=YAML.parse(fs.readFileSync(path.join(root,'.github/workflows/publish-vscode.yml'),'utf8'));
 const steps=workflow.jobs['authoritative-publication'].steps;
 const step=steps.find(step=>step.name==='Install original package publication tools');
 const f=fixture(t),protocol=path.join(f.home,'_protocol/scripts');
 fs.mkdirSync(protocol,{recursive:true});
 fs.copyFileSync(path.join(root,'scripts/install-node-dependencies.sh'),path.join(protocol,'install-node-dependencies.sh'));
 fs.mkdirSync(path.join(f.home,'_package/vscode'),{recursive:true});
 const result=await boundedCommand('/bin/bash',['-e','-o','pipefail','-c',step.run],{
  cwd:path.join(f.home,step['working-directory']??'.'),timeout:5000,maxBuffer:262144,
  env:{...process.env,...step.env,PATH:f.bin+path.delimiter+process.env.PATH,CALL_LOG:f.log,
   FAKE_NODE_EXEC:path.join(f.bin,'node'),INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG:step.env?.INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG?'v0.359.5':'',
   FAKE_DIAGNOSTIC:'npm error publication tool install failed\n',FAKE_STATUS:'17'},
 });
 assert.equal(result.status,17);
 assert.match(result.stderr.toString(),/npm error publication tool install failed/u);
 const calls=fs.readFileSync(f.log,'utf8').trim().split('\n').map(JSON.parse);
 const install=calls.find(call=>call.args.includes('ci'));
 assert.equal(install.nodedir,f.prefix);
 assert.deepEqual(install.args,['ci','--prefix','vscode','--no-audit','--no-fund']);
 assert.equal(install.cwd,path.join(f.home,'_package'));
 assert.equal(steps.find(value=>value.with?.path==='_protocol').with.ref,'${{ github.workflow_sha }}');
 assert.equal(steps.find(value=>value.with?.path==='_package').with.ref,'${{ steps.transfer.outputs.source-commit }}');
 assert.equal(step.env.INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG,'${{ needs.resolve.outputs.tag }}');
});
test('explicit host install reuses only matching installed headers through preferred scoped option',async t=>{
 const f=fixture(t),{result,install}=await run(f,{INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',INSTALL_NODE_DEPENDENCIES_MODE:'ci'});
 assert.equal(result.status,0);assert.equal(install.nodedir,f.prefix);assert.equal(install.legacy,undefined);
 assert.deepEqual(install.args,['--prefix',f.home,'ci','--no-audit','--no-fund']);
 assert.equal(process.env.npm_package_config_node_gyp_nodedir,undefined);
});
test('mismatched and incomplete installed headers refuse before dependency lifecycle starts',async t=>{
 for(const broken of ['version','missing']){
  const f=fixture(t);
  if(broken==='version')fs.writeFileSync(path.join(f.include,'node_version.h'),f.header('0.0.0'));
  else fs.unlinkSync(path.join(f.include,'config.gypi'));
  const {result,install}=await run(f,{INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1'});
  assert.notEqual(result.status,0);assert.equal(install,undefined);
 }
});
test('effective caller configuration and Electron targets retain their existing authority',async t=>{
 for(const config of [{nodedir:'/caller/headers'},{runtime:'electron',target:'42.0.0'},{'dist-url':'https://example.invalid/headers'}]){
  const f=fixture(t);fs.unlinkSync(path.join(f.include,'node.h'));
  const {result,install}=await run(f,{INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',FAKE_CONFIG:JSON.stringify(config)});
  assert.equal(result.status,0);assert.equal(install.nodedir,undefined);
 }
 for(const key of ['npm_config_nodedir','npm_package_config_node_gyp_nodedir','NPM_PACKAGE_CONFIG_NODE_GYP_NODEDIR']){
  const f=fixture(t),{result,install}=await run(f,{INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',[key]:'/caller/headers'});
  assert.equal(result.status,0);assert.equal(key==='npm_config_nodedir'?install.legacy:key==='npm_package_config_node_gyp_nodedir'?install.nodedir:install.uppercase,'/caller/headers');
 }
});
test('host header reuse preserves reviewed, unreviewed and install-script diagnostics without retry',async t=>{
 for(const [diagnostic,status,expected]of [
  ['npm warn deprecated glob@10.5.0: reviewed upstream warning\n',0,'::notice title='],
  ['npm warn deprecated rimraf@2.6.3: old temporary-file cleanup\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated prebuild-install@7.1.3: retired VSCE dependency\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated whatwg-encoding@3.1.1: retired Cheerio dependency\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated node-domexception@1.0.0: use the platform implementation\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated lodash.isequal@4.5.0: retired updater dependency\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated unfamiliar-package@1.0.0: unreviewed\n',1,'Unexpected npm stderr'],
  ['npm warn deprecated uuid@8.3.2: uuid@10 and below is no longer supported. For CommonJS codebases, use uuid@11.\n',1,'Unexpected npm stderr'],
  ['npm warn allow-scripts   example-native@1.0.0 (install: node-gyp rebuild)\n',1,'Unreviewed npm install scripts'],
  ['npm warn install-scripts 1 package has install scripts not yet covered by allowScripts:\n'
    +'npm warn install-scripts   example-native@1.0.0 (install: node-gyp rebuild)\n'
    +'npm warn install-scripts\nnpm warn install-scripts Run `npm install-scripts ls` to review.\n',1,'Unreviewed npm install scripts'],
  ['npm error genuine failure\n',1,'npm error genuine failure'],
 ]){
  const f=fixture(t),{result,calls}=await run(f,{INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:'1',FAKE_DIAGNOSTIC:diagnostic,FAKE_STATUS:diagnostic.startsWith('npm error')?'17':'0'});
  assert.equal(result.status,status);assert((result.stdout.toString()+result.stderr.toString()).includes(expected));
  if(diagnostic.startsWith('npm warn install-scripts')){
   assert.doesNotMatch(result.stderr.toString(),/Unexpected npm stderr/u);
   assert.match(result.stderr.toString(),/approve-scripts --no-allow-scripts-pin example-native/u);
  }
  assert.equal(calls.filter(call=>call.args.includes('install')).length,1);
 }
});
test('pinned packaging can replay reviewed diagnostics from an older Desktop tag', async t => {
 const f=fixture(t),environment={
  INSTALL_NODE_DEPENDENCIES_WINDOWS_ARM_PACKAGING:'1',
  INSTALL_NODE_DEPENDENCIES_MODE:'ci',
  FAKE_DIAGNOSTIC:'npm warn deprecated rimraf@2.6.3: old temporary-file cleanup\n'
   +'npm warn deprecated lodash.isequal@4.5.0: old updater dependency\n'
   +'npm warn deprecated whatwg-encoding@3.1.1: old decoder\n'
   +'npm warn deprecated node-domexception@1.0.0: old fetch-blob dependency\n',
 };
 const older=await run(f,environment);
 assert.equal(older.result.status,0);
 assert.equal((older.result.stdout.toString().match(/::notice title=legacy Desktop/g) ?? []).length,4);
 fs.mkdirSync(path.join(f.home,'scripts'));
 fs.writeFileSync(path.join(f.home,'scripts/check-package-dependencies.mjs'),'');
 const current=await run(f,environment);
 assert.equal(current.result.status,1);
 assert.match(current.result.stderr.toString(),/Unexpected npm stderr/u);
 assert.doesNotMatch(current.result.stdout.toString(),/::notice title=legacy Desktop/u);
});
test('desktop release uses host headers for Linux and macOS dependency installs',()=>{
 const workflow=YAML.parse(fs.readFileSync(path.join(root,'.github/workflows/desktop-release.yml'),'utf8'));
 const steps=Object.values(workflow.jobs).flatMap(job=>job.steps ?? []);
 const usingHeaders=steps.filter(step=>step.env?.INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS);
 assert.deepEqual(usingHeaders.map(step=>step.name),['Install desktop dependencies','Install extension dependencies']);
 const [desktop,extension]=usingHeaders;
 assert.equal(desktop.env.INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS,"${{ runner.os != 'Windows' && '1' || '0' }}");
 assert.equal(desktop.env.INSTALL_NODE_DEPENDENCIES_WINDOWS_ARM_PACKAGING,"${{ matrix.label == 'windows-arm64' && '1' || '0' }}");
 assert.equal(extension.env.INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS,'1');
 const prefetch=steps.find(step=>step.name==='Prefetch electron-builder toolsets');
 const save=steps.find(step=>step.name==='Save completed Windows ARM packaging tool downloads');
 assert.match(save.if,new RegExp('steps\\.'+prefetch.id+'\\.outcome == \'success\'','u'));
 const installer=fs.readFileSync(path.join(root,'scripts/install-node-dependencies.sh'),'utf8');
 assert.doesNotMatch(installer,/--ignore-scripts|GITHUB_ENV/u);
 assert(installer.includes('npm_package_config_node_gyp_nodedir=$host_node_headers'));
});
test('desktop and VS Code install-script reviews follow the locks and include SQLite',()=>{
 for(const directory of ['desktop','vscode']){
  const manifest=JSON.parse(fs.readFileSync(path.join(root,directory,'package.json'),'utf8'));
  const lock=JSON.parse(fs.readFileSync(path.join(root,directory,'package-lock.json'),'utf8'));
  const packages=Object.entries(lock.packages).filter(([location])=>location.startsWith('node_modules/'));
  const name=(location,entry)=>entry.name??location.split('node_modules/').at(-1);
  const lockedNames=new Set(packages.map(([location,entry])=>name(location,entry)));
  for(const [allow,decision] of Object.entries(manifest.allowScripts)){
   assert(lockedNames.has(allow),directory+' reviews a package absent from its lock: '+allow);
   assert.equal(decision,true,directory+' needs a name-only review for '+allow);
  }
  for(const [location,entry] of packages){
   const packageName=name(location,entry);
   // The extension lock omits hasInstallScript for better-sqlite3.
   if(entry.hasInstallScript || packageName === 'better-sqlite3'){
    assert.equal(manifest.allowScripts[packageName],true,directory+' has an unreviewed install script at '+location);
   }
  }
 }
});
test('the native workflow target runs dependency reviews for changes to either workspace',()=>{
 const nativeReview='rust/tests/unit/ci-cd/npm_packaging_policy.rs';
 const source=fs.readFileSync(path.join(root,'rust/tests/unit/workflow_contracts.rs'),'utf8');
 assert.match(source,/#\[path = "ci-cd\/npm_packaging_policy\.rs"\]\s+mod npm_packaging_policy;/u);
 for(const file of [nativeReview,'desktop/package.json','desktop/package-lock.json','vscode/package.json','vscode/package-lock.json']){
  assert.equal(nativeCompileInput(file),true,file);
 }
});

test('npm policy precedence is distinct from an unreviewed install script', async t=>{
 const f=fixture(t);
 const banner='npm warn install-scripts .npmrc allow-scripts setting is being ignored because package.json declares its own allowScripts field\n';
 const {result}=await run(f,{FAKE_DIAGNOSTIC:banner});
 assert.equal(result.status,0);
 assert.match(result.stdout.toString(),/Package install policy/u);
 const blocked=await run(f,{FAKE_DIAGNOSTIC:banner+'npm warn install-scripts   example-native@1.0.0 (install: node-gyp rebuild)\n'});
 assert.equal(blocked.result.status,1);
 assert.match(blocked.result.stderr.toString(),/Unreviewed npm install scripts/u);
});
