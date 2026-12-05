import assert from 'node:assert/strict';
import {createReadStream, readFileSync} from 'node:fs';
import * as fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import test from 'node:test';
import {copyDesktopVendorResources} from '../../../vscode/scripts/vendor-desktop.mjs';

const desktop = fileURLToPath(new URL('../../../desktop/', import.meta.url));
const require = createRequire(path.join(desktop, 'package.json'));
const {assertPackagePaths, resourcesDirectory} = require('./scripts/package-content.cjs');
const manifest = require('./package.json');
const fixture = JSON.parse(readFileSync(new URL('../fixtures/desktop-package-source-boundary.json', import.meta.url)));
const retained = ['node_modules/node-pty/prebuilds/win32-x64/conpty/OpenConsole.exe',
  'node_modules/@link-assistant/web-capture/package.json', 'node_modules/playwright/cli.js',
  'dist-web/app.js', 'browser-runtime/chrome-win64/chrome.exe', 'bin/formal-ai.exe'];

test('captured nested source and build outputs fail before installer creation', () => {
  for (const file of fixture.unexpectedPaths) {
    for (const variant of [file, '/' + file, 'C:\\app\\' + file.replaceAll('/', '\\')]) {
      assert.throws(() => assertPackagePaths([variant]), /repository source dependency/);
    }
  }
  assert.throws(() => assertPackagePaths(['node_modules/another/node_modules/formal-ai-web-bundle/package.json']), /repository source dependency/);
});

test('browser, native engine and real runtime dependencies remain allowed', () => {
  assert.doesNotThrow(() => assertPackagePaths(retained));
  assert.doesNotThrow(() => assertPackagePaths(['node_modules/formal-ai-web-bundle-tools/index.js']));
});

test('the packaged tool router loads with its confinement policy', async t => {
  const destination = await fs.mkdtemp(path.join(tmpdir(), 'formal-ai-vscode-vendor-'));
  t.after(() => fs.rm(destination, {recursive: true, force: true}));
  const source = path.join(desktop, 'lib');
  copyDesktopVendorResources(source, destination);

  const {createToolRouter} = require(path.join(destination, 'tool-router.cjs'));
  assert.equal(typeof createToolRouter, 'function');
  const {loadSpec} = require(path.join(destination, 'confinement.cjs'));
  assert.ok(loadSpec().read_root, 'the packaged router must load its adjacent policy');
  assert.deepEqual(
    readFileSync(path.join(destination, 'tool-router-confinement.lino')),
    readFileSync(path.join(source, 'tool-router-confinement.lino')),
  );
});

test('content audit is configured before installers and locates both resource layouts', () => {
  assert.equal(manifest.build.afterPack, './scripts/package-content.cjs');
  const context = {appOutDir: '/fixture/output', packager: {appInfo: {productFilename: 'formal-ai Desktop'}}};
  assert.equal(resourcesDirectory({...context, electronPlatformName: 'win32'}), path.join(context.appOutDir, 'resources'));
  assert.equal(resourcesDirectory({...context, electronPlatformName: 'darwin'}), path.join(context.appOutDir, 'formal-ai Desktop.app/Contents/Resources'));
});

let builder;
try { builder = require.resolve('app-builder-lib/package.json'); } catch { /* Installed only in hosted desktop packaging. */ }
test('installed electron-builder rejects captured paths while retaining runtime files', {
  skip: !builder && 'actual desktop packager is checked in hosted packaging',
}, () => {
  const upstream = createRequire(builder)('./out/fileMatcher.js');
  const matcher = upstream.getNodeModuleFileMatcher(desktop, path.join(desktop, 'fixture-output'), value => value, {}, {
    config: {...manifest.build, fileOptions: {files: manifest.build.files}}, debugLogger: {isEnabled: false},
  });
  const filter = matcher.createFilter();
  for (const relative of fixture.unexpectedPaths) {
    assert.equal(filter(path.join(desktop, relative), {moduleFullFilePath: relative, isDirectory: () => false}), false, relative);
  }
  for (const relative of retained.filter(file => file.startsWith('node_modules/'))) {
    assert.equal(filter(path.join(desktop, relative), {moduleFullFilePath: relative, isDirectory: () => false}), true, relative);
  }
});

test('installed node-gyp can extract headers from a downloaded stream and a local archive', {
  skip: !builder && 'node-gyp is checked with the installed desktop packager',
}, async t => {
  const builderRequire = createRequire(builder);
  const buildTool = createRequire(builderRequire.resolve('node-gyp/package.json'));
  const archive = builderRequire('tar');
  const installer = buildTool('tar');
  const root = await fs.mkdtemp(path.join(tmpdir(), 'formal-ai-build-headers-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const files = ['headers/test.h', 'headers/notes.txt'];
  await fs.mkdir(path.join(root, 'headers'));
  await Promise.all(files.map(file => fs.writeFile(path.join(root, file), 'test data\n')));
  const file = path.join(root, 'headers.tgz');
  await archive.create({file, cwd: root, gzip: true}, files);

  const local = path.join(root, 'local');
  const downloaded = path.join(root, 'downloaded');
  await Promise.all([fs.mkdir(local), fs.mkdir(downloaded)]);
  const options = {strip: 1, filter: entry => entry.endsWith('.h')};
  await installer.extract({...options, cwd: local, file});
  await pipeline(createReadStream(file), installer.extract({...options, cwd: downloaded}));
  for (const directory of [local, downloaded]) {
    assert.deepEqual(await fs.readdir(directory), ['test.h']);
    assert.equal(await fs.readFile(path.join(directory, 'test.h'), 'utf8'), 'test data\n');
  }
});

test('installed Electron archive glob supports the legacy packager API', {
  skip: !builder && 'the resolved glob is checked with the installed desktop packager',
}, async t => {
  const builderRequire = createRequire(builder);
  const asarRequire = createRequire(builderRequire.resolve('@electron/asar'));
  const glob = asarRequire('glob');
  const cwd = await fs.mkdtemp(path.join(tmpdir(), 'formal-ai-desktop-glob-'));
  t.after(() => fs.rm(cwd, {recursive: true, force: true}));
  await fs.writeFile(path.join(cwd, 'entry.js'), '');
  const pattern = '*.{js,css}';
  assert.equal(glob.hasMagic(pattern), true);
  assert.deepEqual(glob.sync(pattern, {cwd}), ['entry.js']);
  assert.deepEqual(await promisify(glob.glob)(pattern, {cwd}), ['entry.js']);
});
