import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBrowserContext, loadBrowserScript, plain } from './support/browser-runtime.mjs';
import * as server from '../../../js/server/memory-store.mjs';
import * as planner from '../../../js/agentic/crate/memory.mjs';

const context = createBrowserContext();
loadBrowserScript(context, 'js/memory.js');
loadBrowserScript(context, 'js/preferences.js');
const memory = context.FormalAiMemory;
const fixture = readFileSync(new URL('../fixtures/memory-multiline.lino', import.meta.url), 'utf8');
const event = {
  id: 'test', role: 'assistant', content: '一行目\n二行目\r\n\\n\r\t"引用"\\',
  evidence: ['a|b\nc', ''], writeCount: '1',
};

test('browser, server, planner and native fixture agree on the same readable records', () => {
  assert.equal(memory.exportLinksNotation([event]), fixture);
  assert.deepEqual(plain(memory.importFullMemory(fixture).events), [event]);
  for (const [codec, write] of [
    [server, server.exportLinksNotation],
    [planner, planner.exportLinksNotationWithSchema],
  ]) {
    const events = codec.parseLinksNotation(fixture);
    const { writeCount, ...fields } = event;
    assert.deepEqual(events, [codec.memoryEvent({ ...fields, write_count: Number(writeCount) })]);
    assert.equal(write(events, 1), fixture);
    assert.deepEqual(plain(memory.importFullMemory(write(events, 2)).events), [event]);
  }
});

test('event logs and both bundle writers preserve strings, empty values and record boundaries', () => {
  for (const content of [
    'one line', 'first line\nsecond line', 'first line\r\nsecond line', '', '\r', '\n\n',
    'a\\n\\t\\r\\\\n\\\n\t"b"', '\n  event "extra"\n    role "system"\n',
    'en hello\nru привет\nhi नमस्ते\nzh 你好\nes hola\nja こんにちは\u2028終',
  ]) {
    const events = [
      { id: 'test', role: 'assistant', content },
      { id: '次\n\\n', tool: content, inputs: content, outputs: content, demoLabel: content,
        conversationTitle: content, attachments: content, evidence: ['a', 'b\nc'], isDemo: true },
    ];
    const logs = memory.exportLinksNotation(events);
    assert.equal(logs.match(/^  event /gm).length, 2);
    assert.deepEqual(plain(memory.parseLinksNotation(logs)), events);
    assert.deepEqual(plain(memory.importFullMemory(logs.replaceAll('\n', '\r\n')).events), events);
    const preferences = { instruction: content, enabled: true };
    const raw = { ['seed/' + content + '.lino']: 'one\r\ntwo\n' };
    for (const write of [memory.exportFullMemory, memory.exportBundle]) {
      const document = write({ events, preferences, seed: { raw }, info: { userAgent: 'ui ' + content } });
      const parsed = memory.importFullMemory(document);
      assert.deepEqual(plain(parsed.events), events);
      assert.deepEqual(plain(parsed.preferences), preferences);
      assert.deepEqual(plain(parsed.seedFiles), raw);
      assert.equal(parsed.info.user_agent, 'ui ' + content);
    }
    const local = context.FormalAiPreferences;
    assert.deepEqual(plain(local.parse(local.format(preferences))), preferences);
  }
});

test('untrusted keys cannot add an event or change a parsed event identity', () => {
  const key = 'key "ok"\n  demo_memory\n    event "extra"\n    bad';
  const text = memory.exportFullMemory({ preferences: { [key]: 'test' } });
  assert.equal(text.includes('event "extra"'), false);
  assert.deepEqual(plain(memory.parseLinksNotation(
    'demo_memory\n  event "original"\n    id "new"\n    __proto__ "x"\n    isDemo "false"\n',
  )), [{ id: 'original', isDemo: false }]);
});

test('CRLF transport preserves marked bundle sections and literal seed carriage returns', () => {
  const raw = { 'seed/example.lino': 'one\r\ntwo\n' };
  const wire = memory.exportFullMemory({ events: [event], seed: { raw }, preferences: { uiLanguage: 'ja' } });
  const parsed = memory.importFullMemory(wire.replaceAll('\n', '\r\n'));
  assert.deepEqual(plain(parsed.events), [event]);
  assert.deepEqual(plain(parsed.seedFiles), raw);
  assert.equal(parsed.preferences.uiLanguage, 'ja');
});
