// Issue #1677: explain the governed-witness delta. Every changed case is
// compared after replacing the fixture hashes of the files this pull request
// edits (rust/src/lib.rs and the telegram files), so any remaining difference
// is a real change of a case, its scope or its assertions.
// Usage: node experiments/issue-1677/governed-witness-delta.mjs
import { readFileSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deserialize } from 'node:v8';
import { isDeepStrictEqual } from 'node:util';
import { WITNESS } from '../../scripts/refresh-release-specification-witness.mjs';
import { specificationCases } from '../../scripts/lib/rust-specification-cases.mjs';

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const before = deserialize(readFileSync(resolve(root, WITNESS)));
const inventory = specificationCases(root);
const cases = structuredClone(inventory.cases);
const touched = new Map();
for (const item of cases) for (const fixture of item.program?.fixtures ?? []) if (isAbsolute(fixture.file)) fixture.file = 'repo:' + relative(root, fixture.file);
const byId = list => new Map(list.map(item => [item.id, item]));
const [oldCases, newCases] = [byId(before.inventory.cases), byId(cases)];
let other = 0;
for (const [id, next] of newCases) {
  const previous = oldCases.get(id);
  if (!previous) { console.log('new case:', id); other += 1; continue; }
  if (isDeepStrictEqual(previous, next)) continue;
  const normalized = structuredClone(previous);
  for (const [index, fixture] of (normalized.program?.fixtures ?? []).entries()) {
    const now = next.program?.fixtures?.[index];
    if (now && now.file === fixture.file && now.sha256 !== fixture.sha256) {
      touched.set(fixture.file, (touched.get(fixture.file) ?? 0) + 1);
      fixture.sha256 = now.sha256;
    }
  }
  if (!isDeepStrictEqual(normalized, next)) { console.log('case body changed:', id); other += 1; }
}
for (const id of oldCases.keys()) if (!newCases.has(id)) { console.log('removed case:', id); other += 1; }
console.log('fixture hash changes:', Object.fromEntries(touched));
console.log('unsupported before/after:', JSON.stringify(before.inventory.unsupported)?.length, JSON.stringify(inventory.unsupported)?.length);
console.log('other changes:', other);
