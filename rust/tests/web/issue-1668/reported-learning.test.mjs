// Issue #1666/#1668: `formal-ai context learn` printed pretty JSON beside a
// raw diagnostic record. A report now queues the conversation for the
// dreaming thread, and the command confirms that in one sentence in the
// conversation's language. Twin of
// rust/tests/unit/agentic-coding/issue_1668_reported_learning.rs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { decodeDialogTyped } from '../../../../js/logging/typed-codec.mjs';
import { localizedResponse } from '../../../../js/agentic/crate/seed.mjs';
import { conversationLanguage, stripSystemReminders } from '../../../../js/server/conversations.mjs';
import { ensureDataHost } from '../../../../js/server/learning-cycle.mjs';
import {
  drainReportedConversations, enqueueReportedConversation, queueDirectory, queuedItems,
  reportedConversationBlock, reportedLearningRecordPath,
} from '../../../../js/server/reported-learning.mjs';

const context = (content) => ({ messages: [{ role: 'user', content }, { role: 'assistant', content: 'ok' }] });

describe('the reported-conversation dreaming queue', () => {
  let home;
  let memory;
  before(() => {
    ensureDataHost();
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'formal-ai-1668-queue-'));
    memory = path.join(home, 'memory.lino');
  });
  after(() => fs.rmSync(home, { recursive: true, force: true }));

  it('keeps the queue and its record beside the memory log', () => {
    assert.equal(queueDirectory('/m/memory.lino'), '/m/memory.dreaming-queue');
    assert.equal(queueDirectory('/m/memory'), '/m/memory.dreaming-queue');
    assert.equal(reportedLearningRecordPath('/m/memory.lino'), '/m/memory.reported-learning.lino');
  });

  it('queues one lossless dialog record per dialog, replacing a repeated report', () => {
    enqueueReportedConversation(memory, 'ses_a', context('first'));
    const file = enqueueReportedConversation(memory, 'ses_a', context('Привет'));
    assert.deepEqual(queuedItems(memory), [file]);
    const line = fs.readFileSync(file, 'utf8');
    assert.ok(line.startsWith('(formal-ai-log-v1 ') && line.endsWith('\n'));
    assert.deepEqual(decodeDialogTyped(line.trimEnd()), { dialog_id: 'ses_a', context: context('Привет') });
    assert.throws(() => enqueueReportedConversation(memory, '../escape', {}), /unsafe_dialog_path/u);
  });

  it('drains into a reviewable record, rejects malformed items, and yields to foreground work', () => {
    enqueueReportedConversation(memory, 'ses_b', context('Как какать?'));
    fs.writeFileSync(path.join(queueDirectory(memory), 'ses_c.lino'), '{"not": "a record"}\n');
    assert.deepEqual(drainReportedConversations(memory, () => true), { processed: 0, rule_proposals: 0, rejected: 0 });
    assert.equal(queuedItems(memory).length, 3);
    assert.deepEqual(drainReportedConversations(memory), { processed: 2, rule_proposals: 0, rejected: 1 });
    assert.deepEqual(queuedItems(memory), []);
    assert.ok(fs.existsSync(path.join(queueDirectory(memory), 'ses_c.rejected')));
    assert.equal(
      fs.readFileSync(reportedLearningRecordPath(memory), 'utf8'),
      'reported_conversation\n  dialog "ses_a"\n  learning_trace_found "false"\n'
        + 'reported_conversation\n  dialog "ses_b"\n  learning_trace_found "false"\n',
    );
    assert.equal(reportedConversationBlock('x', null), 'reported_conversation\n  dialog "x"\n  learning_trace_found "false"\n');
  });
});

describe('the context learn confirmation', () => {
  before(ensureDataHost);

  it('speaks the language of the latest user message, ignoring harness reminders', () => {
    for (const [content, language] of [
      ['Отправь отчёт об ошибке.', 'ru'],
      ['Send a bug report.', 'en'],
      ['बग रिपोर्ट भेजो', 'hi'],
      ['发送错误报告', 'zh'],
      ['Envía un informe de error, por favor.', 'es'],
      [[{ type: 'text', text: '<system-reminder>Use English.</system-reminder>' }, { type: 'text', text: 'Как какать?' }], 'ru'],
    ]) {
      assert.equal(conversationLanguage(context(content)), language, JSON.stringify(content));
    }
    assert.equal(conversationLanguage({ messages: [] }), 'en');
    assert.equal(conversationLanguage(context('<system-reminder>только напоминание</system-reminder>')), 'en');
  });

  it('strips every system-reminder block, closed or not', () => {
    assert.equal(stripSystemReminders('a <system-reminder>x</system-reminder> b'), 'a  b');
    assert.equal(stripSystemReminders('<system-reminder>x</system-reminder>\nПривет'), 'Привет');
    assert.equal(stripSystemReminders('Привет <system-reminder>unclosed'), 'Привет');
  });

  it('has a queued and a not-queued sentence in five languages', () => {
    assert.equal(
      localizedResponse('context-learn-queued', 'en'),
      'Formal AI saved this conversation to its memory and queued it for learning; the next background dreaming pass will learn from it.',
    );
    assert.equal(
      localizedResponse('context-learn-not-queued', 'en'),
      'Formal AI read this conversation, but this instance runs without persistent memory, so nothing was queued for learning.',
    );
    assert.equal(
      localizedResponse('context-learn-queued', 'zh'),
      'Formal AI 已将此对话保存到记忆中并加入学习队列；下一次后台学习会处理它。',
    );
    assert.equal(
      localizedResponse('context-learn-not-queued', 'es'),
      'Formal AI leyó esta conversación, pero esta instancia funciona sin memoria persistente, así que no se puso nada en cola para aprender.',
    );
    for (const language of ['ru', 'hi', 'es']) {
      for (const intent of ['context-learn-queued', 'context-learn-not-queued']) {
        const text = localizedResponse(intent, language);
        assert.ok(text.startsWith('Formal AI ') && text !== localizedResponse(intent, 'en'), `${intent} ${language}`);
      }
    }
  });
});
