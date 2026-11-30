// Issue #1654: "Как какать?" on macOS fetched the wikiHow page, then lost it because
// the default relative cache directory could not be written. A cache-write failure
// must log a diagnostic and still return the live page; per-record payload bounds
// stay refusals. Mirrors `CachedSourceClient::fetch_with_ttl_seconds` in Rust.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {boundedSourceCacheIo} from '../../../../js/provenance/source-cache-budget.mjs';
import {cacheKey, cachedSourceFetchResult} from '../../../../js/agentic/crate/source_cache.mjs';

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'formal-ai-1654-cache-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  return {directory, root: path.join(directory, 'source-cache')};
}
const URL_RU = 'https://ru.wikihow.com/%D1%85%D0%BE%D1%80%D0%BE%D1%88%D0%BE-%D0%BF%D0%BE%D0%BA%D0%B0%D0%BA%D0%B0%D1%82%D1%8C';

test('a locked cache keeps the fetched page and reports the write failure', t => {
  const {directory, root} = fixture(t);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, '.source-cache-write.lock'), 'another writer');
  const diagnostics = [];
  const io = {...boundedSourceCacheIo(() => Buffer.from('Сядьте на унитаз.')),
    diagnostic: (event, fields) => diagnostics.push({event, ...fields})};
  const result = cachedSourceFetchResult({cacheDir: directory, online: true, io, now: () => 1800000000})(URL_RU);
  assert.equal(result.kind, 'capture');
  assert.equal(result.capture.cached, false);
  assert.equal(result.capture.text, 'Сядьте на унитаз.');
  assert.match(result.cacheWriteError, /EEXIST/u);
  assert.deepEqual(diagnostics.map(entry => entry.event), ['source_fetch.cache_write_failed']);
  assert.equal(fs.existsSync(path.join(root, cacheKey(URL_RU) + '.meta')), false);
});

test('an unwritable cache directory still answers from the live page', t => {
  const {directory} = fixture(t);
  const io = {...boundedSourceCacheIo(() => Buffer.from('ok')),
    writeCapture: () => { throw Object.assign(Error('EACCES: permission denied, mkdir'), {code: 'EACCES'}); }};
  const result = cachedSourceFetchResult({cacheDir: directory, online: true, io})('https://example.test/how-to');
  assert.equal(result.kind, 'capture');
  assert.match(result.cacheWriteError, /EACCES/u);
});

test('per-record payload bounds remain refusals', t => {
  const {directory} = fixture(t);
  const io = {...boundedSourceCacheIo(() => Buffer.from('x')),
    writeCapture: () => { throw Error('source_cache_body_budget_exceeded'); }};
  const result = cachedSourceFetchResult({cacheDir: directory, online: true, io})('https://example.test/huge');
  assert.equal(result.kind, 'error');
  assert.match(result.error, /source_cache_body_budget_exceeded/u);
});
