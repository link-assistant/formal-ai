import assert from 'node:assert/strict';
import fs,{readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
const source=readFileSync(fileURLToPath(new URL('../../../Dockerfile',import.meta.url)),'utf8');
const slimSource=readFileSync(fileURLToPath(new URL('../../../Dockerfile.slim',import.meta.url)),'utf8');
function contract(text,slim=false){
 assert.match(text,/^FROM node:26\.12\.0-bookworm-slim AS node-runtime$/m);
 assert(text.includes('ENV PATH="${BUN_INSTALL}/bin:/usr/local/bin:${PATH}"'));
 assert.doesNotMatch(text,/FROM --platform=\S+ node:/);
 const copy=text.indexOf('COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node');
 assert(text.includes('COPY --from=node-runtime /usr/local/lib/node_modules/npm/ /usr/local/lib/node_modules/npm/'));
 const libraries=text.indexOf('--no-install-recommends libstdc++6 libatomic1');
 const capability=text.indexOf("new RegExp('', 'v')");
 const install=text.indexOf('RUN /usr/local/lib/formal-ai-runtime-tools/scripts/install-container-runtime-tools.sh /home/box/.formal-ai-runtime-tools');
 assert(libraries>text.indexOf(slim?'FROM ubuntu:26.10':'FROM konard/box-dind:2.10.2')&&copy>libraries&&capability>copy&&install>capability);
 assert(text.includes("process.versions.node.split('.')[0] !== '26'"));
 assert.doesNotMatch(text,/apt-get install[^\n]*\bnodejs\b/);
 for(const check of ['"$" --version','agent --version','start-agent --help',
  slim?'COPY scripts/verify-docker-slim-runtime.sh':'COPY scripts/verify-docker-runtime.sh',
  slim?'ENTRYPOINT ["/usr/local/bin/formal-ai"]':'ENTRYPOINT ["/usr/local/bin/formal-ai-dind-entrypoint"]'])assert(text.includes(check));
 for(const tool of ['npm','npx'])assert(text.includes('ln -sf ../lib/node_modules/npm/bin/'+tool+'-cli.js /usr/local/bin/'+tool));
 for(const check of ['npm --version','npx --version'])assert(text.indexOf(check)>text.indexOf('USER box',copy));
}
test('target-native Node26 donor and shared libraries precede agent capability checks',()=>contract(source));
test('slim reuses the same donor payload and launchers without installing distro npm',()=>contract(slimSource,true));
test('both image variants ship and run the greeting and issue form smoke', () => {
 const smoke = readFileSync(new URL('../../../scripts/verify-docker-slim-runtime.sh', import.meta.url), 'utf8');
 const fullSmoke = readFileSync(new URL('../../../scripts/verify-docker-runtime.sh', import.meta.url), 'utf8');
 for (const dockerfile of [source, slimSource]) assert(dockerfile.includes('COPY scripts/verify-docker-slim-runtime.sh /usr/local/bin/verify-formal-ai-slim'));
 assert.match(fullSmoke, /^verify-formal-ai-slim$/m);
 for (const required of ['/mcp', '/telegram/webhook', 'Hello', 'Привет', 'issues\\/new',
  'FORMAL_AI_OFFLINE=1', 'FORMAL_AI_MEMORY_PATH="$smoke_home/memory.lino"',
  'FORMAL_AI_SOURCE_CACHE_DIR="$smoke_home/sources"']) assert(smoke.includes(required));
});
test('DinD marker uses a pinned Alpine Bash image with the isolation controls enabled', () => {
 const smoke = readFileSync(new URL('../../../scripts/verify-docker-runtime.sh', import.meta.url), 'utf8');
 assert.match(smoke, /--image bash:[\d.]+-alpine[\d.]+@sha256:[a-f0-9]{64}\b/u);
 for (const flag of ['--isolated docker', '--init', '--network none', '--security-opt no-new-privileges',
  '--cap-drop ALL', '--memory 512m', '--memory-swap 512m', '--cpus 1', '--pids-limit 256',
  '--volume "$scratch/workspace:/workspace"', '[[ $(cat "$scratch/workspace/marker") == formal-ai-dind-ok ]]']) {
  assert.ok(smoke.includes(flag), flag);
 }
 assert.match(smoke, /-- bash -l -c "\$inner_check"/);
});
test('DinD bind mount gives the nested user write access to the marker only', (t) => {
 const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'formal-ai-dind-marker-'));
 t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
 const smoke = readFileSync(new URL('../../../scripts/verify-docker-runtime.sh', import.meta.url), 'utf8');
 const setup = smoke.match(/trap 'rm -rf -- "\$scratch"' EXIT\n([^]*?)\ninner_check='/)?.[1];
 assert.ok(setup, 'the smoke prepares the bind mount before running the nested command');
 const result = spawnSync('bash', ['-euc', `umask 077; scratch=$1\n${setup}`, 'prepare-workspace', scratch], { encoding: 'utf8' });
 assert.equal(result.status, 0, result.stderr);
 const workspace = path.join(scratch, 'workspace');
 const marker = path.join(workspace, 'marker');
 assert.equal(fs.statSync(scratch).mode & 0o777, 0o700);
 assert.equal(fs.statSync(workspace).mode & 0o777, 0o755);
 assert.equal(fs.statSync(marker).mode & 0o777, 0o666);
 assert.equal(fs.readFileSync(marker, 'utf8'), '');
});
test('DinD checks kernel limits before reporting a successful runtime smoke', (t) => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'formal-ai-cgroup-'));
 t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 const smoke = readFileSync(new URL('../../../scripts/verify-docker-runtime.sh', import.meta.url), 'utf8');
 const [, check] = smoke.match(/inner_check='(set -eu[\s\S]+?)'"\$inner_check"/u);
 const limits = { 'memory.max': '536870912', 'memory.swap.max': '0', 'cpu.max': '100000 100000', 'pids.max': '256' };
 const run = () => spawnSync('bash', ['-c', check.replace('/sys/fs/cgroup', '$1'), 'verify-limits', root], { encoding: 'utf8' });
 for (const [file, value] of Object.entries(limits)) fs.writeFileSync(path.join(root, file), `${value}\n`);
 assert.equal(run().status, 0);
 for (const file of Object.keys(limits)) {
  fs.writeFileSync(path.join(root, file), 'max 100000\n');
  const result = run();
  assert.equal(result.status, 1, file);
  assert.match(result.stderr, /Nested limits differ from the requested values/);
  fs.writeFileSync(path.join(root, file), `${limits[file]}\n`);
 }
});
test('DinD smoke delegates domain controllers before starting the nested daemon', () => {
 const root = new URL('../../../', import.meta.url);
 const entrypoint = readFileSync(new URL('scripts/formal-ai-dind-entrypoint.sh', root), 'utf8');
 assert.match(entrypoint, /FORMAL_AI_DIND_DELEGATE_CGROUP:-0/);
 assert.match(entrypoint, /cgroup\.type.*!= domain/);
 assert.ok(entrypoint.indexOf('formal-ai-init/cgroup.procs') < entrypoint.indexOf('cgroup.subtree_control'));
 assert.match(entrypoint, /if ! printf '\+cpu \+memory \+pids\\n' > "\$cgroup\/cgroup\.subtree_control"; then\n\s+echo 'DinD resource limits require the runner to delegate the cpu, memory and pids controllers to the outer container\.'/);
 assert.match(entrypoint, /^exec \/usr\/local\/bin\/dind-entrypoint\.sh "\$@"$/m);
 for (const file of ['.github/workflows/release.yml', '.github/workflows/container-images.yml']) {
  const workflow = readFileSync(new URL(file, root), 'utf8');
  assert.match(workflow, /docker run --rm --privileged --cgroupns=private --memory=2g \\\n\s+-e FORMAL_AI_CI_VERBOSE \\\n\s+-e FORMAL_AI_DIND_DELEGATE_CGROUP=1 -e DIND_STORAGE_DRIVER=fuse-overlayfs/);
 }
});
test('DinD memory path from main run 45001543202 is writable by the box runtime user', () => {
 const directory = '/home/box/.formal-ai';
 const settings = `FORMAL_AI_MEMORY_PATH=${directory}/memory.lino`;
 const volume = `VOLUME ["/var/lib/docker", "${directory}"]`;
 const ownership = `RUN install -d -m 0700 -o box -g box ${directory}`;
 assert(source.includes(settings), 'the full image must keep its default memory under the runtime home');
 assert(slimSource.includes(settings), 'both variants must use the same memory file');
 assert(source.includes(volume), 'Docker must persist the new default directory');
 const createDirectory = source.indexOf(ownership);
 assert(createDirectory > source.lastIndexOf('USER root') && createDirectory < source.indexOf(volume),
  'the root build stage must set permissions before Docker initializes a fresh volume');

 const compose = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');
 const desktop = readFileSync(new URL('../../../desktop/lib/shared-memory.cjs', import.meta.url), 'utf8');
 assert.deepEqual([...compose.matchAll(/FORMAL_AI_MEMORY_PATH: (.+)/g)].map(match => match[1]),
  Array(3).fill(`${directory}/memory.lino`));
 assert.deepEqual([...compose.matchAll(/\$\{HOME\}\/\.formal-ai:(.+)/g)].map(match => match[1]),
  Array(3).fill(directory));
 assert.equal(desktop.match(/const CONTAINER_MEMORY_DIRECTORY = "(.+)"/)?.[1], directory);
});
test('Telegram quick start uses Docker-initialized state and only needs the bot token', () => {
 const guide = readFileSync(new URL('../../../docs/configuration/telegram.md', import.meta.url), 'utf8');
 const quickStart = guide.split('### Quick start\n')[1]?.split('\n### ')[0] ?? '';
 const command = quickStart.match(/```bash\n(docker run[^]*?)\n```/u)?.[1];
 assert.ok(command, 'the quick start needs a standalone Docker command for a fresh host');
 const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
 assert.ok(readme.includes(command), 'the README and setup guide should use the same command');
 for (const landingPath of ['../../../js/telegram/telegram.js', '../../../ts/telegram/telegram.ts']) {
  const landing = readFileSync(new URL(landingPath, import.meta.url), 'utf8');
  const siteChrome = {
   createChooser({ sections }) {
    assert.equal(sections[0].commands[0].command, command, landingPath);
   },
  };
  runInNewContext(landing, { FormalAiSiteChrome: siteChrome });
 }
 const landingHtml = readFileSync(new URL('../../../js/telegram/index.html', import.meta.url), 'utf8');
 assert.equal(landingHtml.match(/<pre class="command-pre"><code>([^]*?)<\/code><\/pre>/u)?.[1], command);
 const args = command.replace(/\\\n\s*/gu, ' ').split(/\s+/u);
 assert.deepEqual(args.slice(0, 3), ['docker', 'run', '-d']);
 assert.deepEqual(args.flatMap((arg, index) => arg === '-e' ? [args[index + 1]] : []), [
  'TELEGRAM_BOT_TOKEN=123:abc',
 ]);
 assert.deepEqual(args.flatMap((arg, index) => arg === '-v' ? [args[index + 1]] : []), [
  'formal-ai-telegram-state:/home/box/.formal-ai',
  'formal-ai-telegram-docker:/var/lib/docker',
 ]);
 assert.equal(args.at(-1), 'ghcr.io/link-assistant/formal-ai:latest');
});
test('Node18 regression is rejected in both images',()=>{
 for(const [text,slim] of [[source,false],[slimSource,true]])assert.throws(()=>contract(text.replace('node:26.12.0-bookworm-slim','node:18.19.1-bookworm-slim'),slim));
});
test('architecture pin and missing capability fail closed',()=>{
 for(const [text,slim] of [[source,false],[slimSource,true]]){
  assert.throws(()=>contract(text.replace('FROM node:','FROM --platform=linux/amd64 node:'),slim));
  assert.throws(()=>contract(text.replace("new RegExp('', 'v')",'true'),slim));
  assert.throws(()=>contract(text.replace('libstdc++6 libatomic1','nodejs'),slim));
  assert.throws(()=>contract(text.replace('ln -sf ../lib/node_modules/npm/bin/npx-cli.js','true'),slim));
 }
});

test('captured Hive npm failure is repaired by the shipped package payload and launchers',t=>{
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'formal-ai-npm-image-control-'));
 t.after(()=>fs.rmSync(scratch,{recursive:true,force:true}));
 const prefix=path.join(scratch,'usr','local'),bin=path.join(prefix,'bin'),project=path.join(scratch,'project');
 fs.mkdirSync(bin,{recursive:true});fs.mkdirSync(project);
 fs.symlinkSync(process.execPath,path.join(bin,'node'));
 for(const name of ['user.npmrc','global.npmrc'])fs.writeFileSync(path.join(scratch,name),'');
 const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^npm_/iu.test(key))),
  PATH:bin,HOME:scratch,NPM_PROJECT:project,npm_config_userconfig:path.join(scratch,'user.npmrc'),
  npm_config_globalconfig:path.join(scratch,'global.npmrc'),npm_config_cache:path.join(scratch,'cache'),
  npm_config_update_notifier:'false'};
 const captured=readFileSync(new URL('../fixtures/container/npm-missing.log',import.meta.url),'utf8');
 const original=captured.match(/^RUN (npm .+)$/m)[1].replace('/opt/hive-e2e','"$NPM_PROJECT"');
 const invoke=command=>spawnSync('/bin/sh',['-c',command],{cwd:project,env,encoding:'utf8',timeout:15000,maxBuffer:1048576});
 const missing=invoke(original);
 assert.equal(missing.status,127);assert.match(missing.stderr,/npm: (?:command )?not found/u);
 assert.match(captured,/npm: command not found/u);
 // Emulate only the immutable donor COPY and launcher instructions, using the
 // genuine npm bundled with the test runner's Node. No image or network is used.
 const npmCli=fs.realpathSync(path.join(path.dirname(process.execPath),'npm'));
 const donor=path.dirname(path.dirname(npmCli));
 assert.equal(JSON.parse(readFileSync(path.join(donor,'package.json'))).name,'npm');
 const payload=source.match(/^COPY --from=node-runtime (\/usr\/local\/lib\/node_modules\/npm\/) (\/usr\/local\/lib\/node_modules\/npm\/)$/m);
 assert(payload,'the same official Node donor must supply npm');
 fs.cpSync(donor,path.join(scratch,payload[2]),{recursive:true});
 const launchers=[...source.matchAll(/\bln -sf (\S+) (\/usr\/local\/bin\/(?:npm|npx))/g)];
 assert.deepEqual(launchers.map(row=>path.basename(row[2])).sort(),['npm','npx']);
 for(const row of launchers){
  const link=spawnSync('/bin/ln',['-sf',row[1],path.join(bin,path.basename(row[2]))],{encoding:'utf8',timeout:5000});
  assert.equal(link.status,0,link.stderr);
 }
 const name='formal-ai-offline-package-control',version='1.0.0';
 fs.writeFileSync(path.join(project,'package.json'),JSON.stringify({name,version,private:true,scripts:{install:'exit 73'}}));
 fs.writeFileSync(path.join(project,'package-lock.json'),JSON.stringify({name,version,lockfileVersion:3,requires:true,packages:{'':{name,version,hasInstallScript:true}}}));
 const installed=invoke(original+' --offline --no-audit --no-fund');
 assert.equal(installed.error,undefined);assert.equal(installed.status,0,installed.stderr);
 for(const tool of ['npm','npx']){
  const observed=invoke(tool+' --version');assert.equal(observed.status,0,observed.stderr);
  assert.match(observed.stdout.trim(),/^\d+\.\d+\.\d+$/u);
 }
});
