import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

export const runtimeIsolation = Object.freeze(['--network', 'none', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges', '--no-healthcheck']);
const hiveRoot = '/opt/current-hive';
const runtimeRoot = '/opt/work-item-runtime';
const runtimeDirectory = fileURLToPath(new URL('./runtime-dependencies', import.meta.url));

export const hiveSolveArgs = Object.freeze(['--import', runtimeRoot + '/preload.mjs', hiveRoot + '/src/solve.mjs']);
export const hiveRuntimeMounts = hive => [hive + ':' + hiveRoot + ':ro', runtimeDirectory + ':' + runtimeRoot + ':ro'];

/** Pull the admitted platform image and exercise its executable and checkout before any effect. */
export async function acquireWorkItemRuntime({command, hive, hiveSource, publishedRuntime, tool}) {
  assert(['agent', 'claude', 'codex'].includes(tool));
  assert.equal((await command('git', ['-C', hive, 'rev-parse', 'HEAD'])).stdout.toString().trim(), hiveSource);
  const {image, version} = publishedRuntime.slim;
  assert.match(image, /^ghcr\.io\/link-assistant\/formal-ai@sha256:[a-f0-9]{64}$/u);
  assert.match(version, /^\d+\.\d+\.\d+$/u);
  assert.match(publishedRuntime.binarySha256, /^[a-f0-9]{64}$/u);
  await command('docker', ['pull', image], {timeout: 600_000});
  const [inspection] = JSON.parse((await command('docker', ['image', 'inspect', image])).stdout);
  assert.ok(inspection.RepoDigests.includes(image), 'local runtime must retain the admitted registry digest');
  const imageId = inspection.Id;
  assert.match(imageId, /^sha256:[a-f0-9]{64}$/u);

  const args = ['run', '--rm', '--user', 'box', ...runtimeIsolation];
  const {stdout} = await command('docker', [...args, '--entrypoint', '/bin/sh', imageId, '-ec',
    'printf "%s\\n" "$PATH"; sha256sum /usr/local/bin/formal-ai; formal-ai --version; "$1" --version',
    'work-item-runtime', tool]);
  const [imagePath, binaryHash, actualVersion, ...clientVersionLines] = stdout.toString().trimEnd().split('\n');
  const clientVersion = clientVersionLines.join('\n').trim();
  assert.ok(imagePath?.startsWith('/'), 'absolute runtime PATH required');
  const binarySha256 = binaryHash?.split(/\s+/u)[0];
  assert.equal(binarySha256, publishedRuntime.binarySha256, 'slim binary must match admitted published bytes');
  assert.equal(actualVersion, 'formal-ai ' + version);
  assert.ok(clientVersion, 'client version output required');
  const mounts = hiveRuntimeMounts(hive).flatMap(mount => ['--volume', mount]);
  // An invalid URL loads the full CLI before reaching a deterministic exit
  // that cannot create a draft or make any repository change.
  const boot = await command('docker', [...args, ...mounts, '--entrypoint', '', imageId, 'node', ...hiveSolveArgs,
    'not-an-issue-url', '--only-prepare-command', '--no-tool-update'], {requireSuccess: false});
  assert.equal(boot.status, 1, 'Hive solve must reject the probe URL');
  assert.ok(!boot.signal && !boot.error && !boot.timed_out && boot.cleanup_complete, 'Hive solve must exit normally');
  assert.match(boot.stderr.toString(), /Invalid GitHub URL/u, 'Hive solve must reach its URL validator offline');
  return {image, imageId, imagePath, binarySha256, actualVersion, clientVersion};
}
