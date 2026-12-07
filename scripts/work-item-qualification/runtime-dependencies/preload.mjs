import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeUse} from 'use-m';

const {dependencies} = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

// Hive's bootstrap accepts a caller-provided use-m instance. Load the frozen
// packages through the real loader without any CDN or npm access in the task.
globalThis.use = await makeUse({
  specifierResolver(specifier) {
    const versionSeparator = specifier.lastIndexOf('@');
    const name = specifier.slice(0, versionSeparator);
    assert.ok(versionSeparator > 0 && name !== 'use-m' && Object.hasOwn(dependencies, name)
      && dependencies[name] === specifier.slice(versionSeparator + 1),
    'work-item runtime has no locked dependency for ' + specifier);
    return import.meta.resolve(name);
  }
});
