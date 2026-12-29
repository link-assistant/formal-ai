// Issue #1654: `formal-ai with codex` must give Codex its interactive question tool
// outside Plan mode, and the flag that enables it must not add Codex's
// "Under-development features enabled" warning to every session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SEED = new URL('../../../../data/seed/client-integrations.lino', import.meta.url);
const EMBEDDED = new URL('../../../../rust/embedded/data/seed/client-integrations.lino', import.meta.url);

/** The lines of the `tool "codex"` block. */
function codexBlock(text) {
  const lines = text.split('\n');
  const start = lines.indexOf('  tool "codex"');
  assert.ok(start >= 0, 'the seed declares the codex integration');
  const end = lines.findIndex((line, index) => index > start && /^  tool "/u.test(line));
  return lines.slice(start, end < 0 ? undefined : end);
}

for (const setter of ['temp_home_toml_set', 'toml_set']) {
  test(`codex ${setter} enables request_user_input and suppresses its warning`, () => {
    const block = codexBlock(fs.readFileSync(SEED, 'utf8')).map((line) => line.trim());
    for (const setting of [
      'web_search=live',
      'features.default_mode_request_user_input=boolean:true',
      'suppress_unstable_features_warning=boolean:true',
    ]) {
      assert.ok(block.includes(`${setter} "${setting}"`), `${setter} ${setting}`);
    }
  });
}

test('only ephemeral Codex homes disable daemon auto-start (#1722)', () => {
  const block = codexBlock(fs.readFileSync(SEED, 'utf8'));
  const settings = block.filter((line) => line.includes('features.daemon_auto_start='));
  assert.deepEqual(settings.map((line) => line.trim()), [
    'temp_home_toml_set "features.daemon_auto_start=boolean:false"',
  ]);
});

test('the embedded seed matches the data seed', () => {
  assert.equal(fs.readFileSync(EMBEDDED, 'utf8'), fs.readFileSync(SEED, 'utf8'));
});
