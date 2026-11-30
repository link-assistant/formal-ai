import test from 'node:test';
import assert from 'node:assert/strict';
import {checkVersions} from '../../../../scripts/ci-pull-request-admission.mjs';

test('package version parser accepts valid table, string and key spellings', () => {
  const base = '[package]\nversion = "1.2.3"\n';
  for (const text of [
    "[ 'package' ] # release\n  version = '1.2.3' # literal\n",
    "[package]\n'" + "version' = '1.2.3'\n",
    'package = { version = "1.2.3" }\n',
    '[package]\nversion = "1.2.\\u0033"\n',
    '[package]\r\nversion = "1.2.3"\r\n',
  ]) checkVersions(text, base);
});

test('package version parser refuses malformed, duplicate and inherited identities', () => {
  const base = '[package]\nversion = "1.2.3"\n';
  for (const text of [
    '[package]\nversion = "1.2.3"\nversion = "1.2.4"\n',
    '[package]\nversion = "1.2.3" trailing\n',
    '[package]\nversion = "1.2.3"\n[package]\nversion = "1.2.3"\n',
    '[package]\nversion.workspace = true\n',
    '[package]\nversion = { workspace = true }\n',
    '[package]\nversion = true\n',
    '[package]\nversion = ""\n',
    '[dependencies.decoy]\nversion = "1.2.3"\n',
  ]) {
    assert.throws(() => checkVersions(text, base));
    assert.throws(() => checkVersions(base, text));
  }
});

test('package version parser cannot use a table header inside a multiline string', () => {
  const decoy = 'description = \'\'\'\n[package]\nversion = "9.9.9"\n\'\'\'\n';
  const base = decoy + '[package]\nversion = "1.2.3"\n';
  const changed = decoy + '[package]\nversion = "1.2.4"\n';
  assert.throws(() => checkVersions(changed, base));
  checkVersions(base, '[package]\nversion = "1.2.3"\n');
});
