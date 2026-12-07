import assert from 'node:assert/strict';

export const runtimeIsolation = Object.freeze(['--network', 'none', '--cap-drop', 'ALL',
  '--security-opt', 'no-new-privileges', '--no-healthcheck']);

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
  const help = await command('docker', [...args, '--volume', hive + ':/opt/current-hive:ro',
    '--entrypoint', '', imageId, 'node', '/opt/current-hive/src/solve.mjs', '--help']);
  assert.match(help.stdout.toString(), /--tool(?:\s|=)/u, 'Hive solve CLI must load in the qualified runtime');
  return {image, imageId, imagePath, binarySha256, actualVersion, clientVersion};
}
