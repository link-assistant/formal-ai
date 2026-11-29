// Issue #1654: the reported sessions (#1648, #1652, #1653) exported every
// request and reply, but not why the solver answered "Не удалось найти
// проверенные инструкции": the wikiHow lookups it tried and how each failed
// went only to the process-wide log. The diagnostics a request emits are now
// kept with its exchange, so `formal-ai context export --source server` (and
// the report built from it) carries them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {withDialogScope, writeDialogExchange} from '../../../../js/server/dialog-log.mjs';
import {loadConversationContext} from '../../../../js/server/conversations.mjs';
import {createLogger} from '../../../../js/server/structured-log.mjs';

const DIALOG = 'issue-1654-diagnostics';
const HEADERS = [['x-formal-ai-dialog-id', DIALOG]];
const REQUEST = '{"model":"formal-ai","messages":[{"role":"user","content":"Как какать?"}]}';
const REPLY = '{"type":"message","role":"assistant","content":[{"type":"text","text":"…"}]}';

function withLogDirectory(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'formal-ai-issue-1654-'));
  try {
    return run(directory);
  } finally {
    fs.rmSync(directory, {recursive: true, force: true});
  }
}

test('a request keeps the diagnostics it emitted with its exchange', () => withLogDirectory((directory) => {
  const logger = createLogger({level: 'debug', env: {}});
  withDialogScope(HEADERS, () => {
    logger.log('debug', 'source', {component: 'procedure.retrieval', detail: 'wikihow: ru.wikihow.com HTTP 500'});
    writeDialogExchange(directory, 'POST', '/v1/messages', HEADERS, REQUEST, 200, 'application/json', REPLY);
  }, {path: '/v1/messages', body: REQUEST});

  const context = loadConversationContext(DIALOG, {FORMAL_AI_DIALOG_LOG_DIR: directory});
  const [exchange] = context.server_logs;
  assert.equal(exchange.diagnostics.length, 1);
  const [diagnostic] = exchange.diagnostics;
  assert.equal(diagnostic.dialog_id, DIALOG, 'the record names the dialog it was emitted for');
  assert.equal(diagnostic.component, 'procedure.retrieval');
  assert.match(diagnostic.metadata.detail, /HTTP 500/u);
}));

test('each exchange keeps only its own diagnostics, and none outside a request', () => withLogDirectory((directory) => {
  const logger = createLogger({level: 'debug', env: {}});
  withDialogScope(HEADERS, () => {
    logger.log('debug', 'first', {component: 'server'});
    writeDialogExchange(directory, 'POST', '/v1/messages', HEADERS, REQUEST, 200, 'application/json', REPLY);
    writeDialogExchange(directory, 'POST', '/v1/messages', HEADERS, REQUEST, 200, 'application/json', REPLY);
  }, {path: '/v1/messages', body: REQUEST});
  logger.log('debug', 'outside', {component: 'server'});
  writeDialogExchange(directory, 'POST', '/v1/messages', HEADERS, REQUEST, 200, 'application/json', REPLY);

  const exchanges = loadConversationContext(DIALOG, {FORMAL_AI_DIALOG_LOG_DIR: directory}).server_logs;
  assert.deepEqual(exchanges.map((exchange) => (exchange.diagnostics ?? []).map((record) => record.kind)), [['first'], [], []]);
}));
