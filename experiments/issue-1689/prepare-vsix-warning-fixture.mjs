import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.argv[2]);
mkdirSync(resolve(root, 'dist', 'runtime'), { recursive: true });

const manifest = {
  name: 'runtime-file-warning-repro',
  displayName: 'Runtime File Warning Reproduction',
  version: '0.0.1',
  publisher: 'fixture-only',
  engines: { vscode: '^1.100.0' },
  main: './dist/extension.cjs',
  repository: { type: 'git', url: 'https://github.com/microsoft/vscode-vsce' },
  activationEvents: ['onStartupFinished'],
  files: ['dist', 'LICENSE.txt', 'README.md'],
};
writeFileSync(resolve(root, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(resolve(root, 'LICENSE.txt'), 'CC0-1.0 fixture\n');
writeFileSync(resolve(root, 'README.md'), '# Runtime file warning reproduction\n');
writeFileSync(resolve(root, 'dist', 'extension.cjs'), `exports.activate = () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  return Array.from({ length: 101 }, (_, index) =>
    readFileSync(join(__dirname, 'runtime', index + '.js'), 'utf8'));
};
`);

// These scripts model files served to a second JavaScript runtime. They are
// packaged beside the single CommonJS extension entry point and read as bytes.
for (let index = 0; index <= 100; index++) {
  writeFileSync(resolve(root, 'dist', 'runtime', `${index}.js`), `globalThis.value = ${index};\n`);
}
