// Issue #1654: Claude Code's auto-mode classifier rides on the user's session.
// Its `<transcript>` showed up as a user turn and `<block>no` as an agent turn
// in the report's "Reproduction of dialog". The exchange stays in the proxy
// trace for diagnosis but adds no turns to the conversation record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {writeDialogExchange} from '../../../../js/server/dialog-log.mjs';
import {isAutoModeClassifierBody} from '../../../../js/server/auto-mode-classifier.mjs';

const CLASSIFIER = JSON.stringify({
  model: 'formal-ai',
  system: [{type: 'text', text: 'You are a security monitor for autonomous AI coding agents. Answer <block>no</block> to allow.'}],
  messages: [{role: 'user', content: '<transcript>\n{"user":"hello"}\n</transcript>'}],
  stop_sequences: ['</block>'],
});
const VERDICT = '{"type":"message","role":"assistant","content":[{"type":"text","text":"<block>no"}]}';

test('the classifier envelope is recognised by its system prompt only', () => {
  assert.equal(isAutoModeClassifierBody(CLASSIFIER), true);
  assert.equal(isAutoModeClassifierBody(Buffer.from(CLASSIFIER)), true);
  assert.equal(isAutoModeClassifierBody('{"system":"You are Claude Code.","messages":[]}'), false);
  assert.equal(isAutoModeClassifierBody('{"messages":[{"role":"user","content":"security monitor for autonomous AI coding agents <block>no</block>"}]}'), false,
    'a user quoting the markers is still the dialog');
  assert.equal(isAutoModeClassifierBody('not json'), false);
});

test('a classifier exchange is traced but adds no conversation turns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'formal-ai-issue-1654-'));
  try {
    const headers = [['x-formal-ai-dialog-id', 'classifier']];
    const conversation = path.join(dir, 'classifier.conversation.lino');
    const trace = writeDialogExchange(dir, 'POST', '/v1/messages', headers, CLASSIFIER, 200, 'application/json', VERDICT);
    assert.ok(fs.existsSync(trace), 'the proxy trace keeps the classifier exchange');
    assert.equal(fs.existsSync(conversation), false);
    writeDialogExchange(dir, 'POST', '/v1/messages', headers,
      '{"model":"formal-ai","system":"You are Claude Code.","messages":[{"role":"user","content":"hello"}]}',
      200, 'application/json', '{"type":"message","role":"assistant","content":[{"type":"text","text":"Hi"}]}');
    assert.ok(fs.existsSync(conversation), 'an ordinary exchange still records its turns');
    assert.doesNotMatch(fs.readFileSync(conversation, 'utf8'), /block>no|transcript>/u);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
