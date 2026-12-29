// Issue #1677 (copied from issue #1654): rebuild the governed specification witness the way the release
// refresh does (scripts/refresh-release-specification-witness.mjs) and report
// every case and source hash that differs from the committed witness.
// Usage: node experiments/issue-1677/refresh-governed-witness.mjs [--write]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import { isDeepStrictEqual } from 'node:util';
import { WITNESS } from '../../scripts/refresh-release-specification-witness.mjs';
import { specificationCases } from '../../scripts/lib/rust-specification-cases.mjs';

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const digest = value => createHash('sha256').update(value).digest('hex');
const file = resolve(root, WITNESS);
const before = deserialize(readFileSync(file));
const inventory = specificationCases(root);
const cases = structuredClone(inventory.cases);
for (const item of cases) for (const fixture of item.program?.fixtures ?? []) if (isAbsolute(fixture.file)) {
  const name = relative(root, fixture.file);
  if (name.startsWith('..')) throw new Error('fixture escaped source root');
  fixture.file = 'repo:' + name;
}
const sourceManifest = readdirSync(resolve(root, 'rust/tests/unit/specification'), { recursive: true })
  .map(String).filter(name => name.endsWith('.rs')).sort()
  .map(name => { const path = 'rust/tests/unit/specification/' + name; return { path, sha256: digest(readFileSync(resolve(root, path))) }; });
const after = { inventory: { ...inventory, cases }, sourceManifest };

const byId = list => new Map(list.map(item => [item.id, item]));
const [oldCases, newCases] = [byId(before.inventory.cases), byId(after.inventory.cases)];
for (const id of new Set([...oldCases.keys(), ...newCases.keys()])) {
  if (!isDeepStrictEqual(oldCases.get(id), newCases.get(id))) console.log('case changed:', id);
}
for (const key of Object.keys({ ...before.inventory, ...after.inventory })) {
  if (key !== 'cases' && !isDeepStrictEqual(before.inventory[key], after.inventory[key])) console.log('inventory field changed:', key);
}
const oldSources = new Map(before.sourceManifest.map(item => [item.path, item.sha256]));
for (const { path, sha256 } of sourceManifest) if (oldSources.get(path) !== sha256) console.log('source hash changed:', path);
if (process.argv.includes('--write')) { writeFileSync(file, serialize(after)); console.log('wrote', WITNESS); }
