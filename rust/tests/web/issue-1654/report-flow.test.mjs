// Issue #1654: the agentic issue-report flow as Codex 0.172 and Claude Code drive it.
// Captured defects: Codex asked nothing interactively (single-choice tool, Plan-only,
// rejected in `codex exec`), the final message was English in a Russian dialog,
// the export commands were unreadable `set -eu; mktemp ...` scripts, and raw tool
// envelopes (Chunk ID, formal-ai-log-v1) leaked into the answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {installNodeHost} from '../../../../js/agentic/node-host.mjs';
import {WorkerHost} from '../../../../js/server/worker-host.mjs';
import {planReportFlow} from '../../../../js/agentic/report_issue.mjs';
await installNodeHost(new WorkerHost({WebAssembly:{instantiate(){throw Error('LocalWasmExecutionForbidden');},compile(){throw Error('LocalWasmExecutionForbidden');}}}));

const CODEX = ['request_user_input', 'exec_command'];
const dialog = (request = 'Зарепорти баг') => [
  {role: 'user', content: 'Как какать?'},
  {role: 'assistant', content: 'Не знаю.'},
  {role: 'user', content: request},
];
const call = (id, planned) => ({id, type: 'function', function: {name: planned.tool, arguments: planned.arguments}});
function answer(messages, planned, content, failed = false) {
  const toolCall = call('step-' + messages.length, planned);
  messages.push({role: 'assistant', content: '', tool_calls: [toolCall]},
    {role: 'tool', name: toolCall.function.name, tool_call_id: toolCall.id, content, is_error: failed});
}
const SANDBOX_FAILURE = [
  'Chunk ID: ce90bd', 'Wall time: 0.0000 seconds', 'Process exited with code 1', 'Original token count: 32', 'Output:',
  'mktemp: mkdtemp failed on /var/folders/x/T//formal-ai-export.K7bbRB: Operation not permitted',
  '(formal-ai-log-v1 (object (field component (string structured_log))))',
].join('\n');

function chooseEverything(messages) {
  const ask = planReportFlow(messages, CODEX);
  answer(messages, ask.calls[0], 'request_user_input is not supported in exec mode for thread 0199', true);
  const rendered = planReportFlow(messages, CODEX);
  messages.push({role: 'assistant', content: rendered.answer}, {role: 'user', content: '1, 2, 3, 4'});
  return {ask, rendered};
}

test('Codex gets an interactive single-choice question whose presets name the original options', () => {
  const plan = planReportFlow(dialog(), CODEX);
  assert.equal(plan.kind, 'tool_calls');
  assert.equal(plan.calls[0].tool, 'request_user_input');
  const [question] = JSON.parse(plan.calls[0].arguments).questions;
  assert.equal(question.multiple, false);
  assert.equal(question.multiSelect, false);
  assert.equal(question.question, 'Что вы хотите отправить? Выберите один вариант.');
  assert.ok(question.options.length >= 2 && question.options.length <= 3, 'Codex accepts two or three options');
  assert.match(question.options[0].label, /рекомендуется/u, 'the recommended option comes first');
  assert.ok(question.options.some(option => option.label.includes('Журнал агента') && option.label.includes('Журнал сервера')));
});

test('Claude Code keeps a multi-select question with every report destination', () => {
  const plan = planReportFlow(dialog('Report a bug'), ['AskUserQuestion', 'Bash']);
  const [question] = JSON.parse(plan.calls[0].arguments).questions;
  assert.equal(question.multiSelect, true);
  assert.equal(question.options.length, 4);
  assert.equal(question.question, 'What would you like to report? Select one or more.');
});

test('a rejected question tool falls back to numbered text instead of asking again', () => {
  const messages = dialog();
  const {rendered} = chooseEverything(messages);
  assert.equal(rendered.kind, 'final');
  assert.match(rendered.answer, /^Что вы хотите отправить\? Выберите один или несколько вариантов\.\n1\. /u);
  assert.match(rendered.answer, /4\. /u);
});

test('numbered choices run one readable formal-ai command per destination with sandbox escalation', () => {
  const messages = dialog();
  chooseEverything(messages);
  const commands = [];
  for (let step = 0; step < 6; step += 1) {
    const plan = planReportFlow(messages, CODEX);
    if (plan.kind === 'final') break;
    assert.equal(plan.calls[0].tool, 'exec_command');
    const args = JSON.parse(plan.calls[0].arguments);
    assert.equal(args.sandbox_permissions, 'require_escalated');
    assert.match(args.justification, /нужен доступ к сети/u);
    commands.push(args.command ?? args.cmd);
    answer(messages, plan.calls[0], 'ok: /tmp/formal-ai-export.x/formal-ai-' + step + '.lino');
  }
  assert.equal(commands.length, 4);
  assert.deepEqual(commands.slice(0, 3), [
    "formal-ai context export --session 'latest' --source harness --save",
    "formal-ai context export --session 'latest' --source server --save",
    "formal-ai context learn --session 'latest'",
  ]);
  assert.match(commands[3], /^formal-ai report create-issue --session 'latest' /u);
  for (const command of commands) {
    assert.doesNotMatch(command, /\n|set -eu|command -v|mktemp|printf|export_dir/u, command);
  }
});

test('failures are reported in the dialog language without raw tool envelopes', () => {
  const messages = dialog();
  chooseEverything(messages);
  let plan;
  for (let step = 0; step < 6; step += 1) {
    plan = planReportFlow(messages, CODEX);
    if (plan.kind === 'final') break;
    answer(messages, plan.calls[0], SANDBOX_FAILURE, true);
  }
  assert.equal(plan.kind, 'final');
  assert.match(plan.answer, /^Не удалось создать задачу на GitHub\./u);
  assert.match(plan.answer, /Песочница клиента заблокировала это действие/u);
  assert.match(plan.answer, /экспорт журнала агента: mktemp: mkdtemp failed/u);
  assert.doesNotMatch(plan.answer, /Chunk ID|Wall time|formal-ai-log-v1|Original token count/u);
  assert.doesNotMatch(plan.answer, /Could not|Failed to|sandbox/u, 'no English sentences in a Russian dialog');
});

test('a missing formal-ai executable is explained instead of echoed as a shell error', () => {
  const messages = dialog('Report a bug');
  const ask = planReportFlow(messages, ['Bash']);
  messages.push({role: 'assistant', content: ask.answer}, {role: 'user', content: '1'});
  const plan = planReportFlow(messages, ['Bash']);
  assert.equal(plan.calls[0].tool, 'Bash');
  answer(messages, plan.calls[0], '/bin/bash: line 1: formal-ai: command not found', true);
  const final = planReportFlow(messages, ['Bash']);
  assert.equal(final.kind, 'final');
  assert.match(final.answer, /The formal-ai command is not installed where the client runs commands\./u);
});

const LOCALIZED_DIALOGS = [
  {language: 'hi', turns: ['कैसे सोएं?', 'मुझे नहीं पता।', 'समस्या की रिपोर्ट करें'],
    preset: 'आप क्या रिपोर्ट करना चाहेंगे? एक विकल्प चुनें।', multi: /^आप क्या रिपोर्ट करना चाहेंगे\?/u},
  {language: 'zh', turns: ['怎么睡觉？', '我不知道。', '报告这个错误'],
    preset: '您想报告什么？请选择一个选项。', multi: /^您想报告什么？/u},
  {language: 'es', turns: ['¿Cómo dormir?', 'No lo sé.', 'Reporta este error'],
    preset: '¿Qué quieres informar? Elige una opción.', multi: /^¿Qué quieres informar\?/u},
];
for (const {language, turns, preset, multi} of LOCALIZED_DIALOGS) {
  test(`the report question stays in ${language} for Codex and for the text fallback`, () => {
    const messages = turns.map((content, index) => ({role: index % 2 ? 'assistant' : 'user', content}));
    const ask = planReportFlow(messages, CODEX);
    const [question] = JSON.parse(ask.calls[0].arguments).questions;
    assert.equal(question.question, preset);
    answer(messages, ask.calls[0], 'request_user_input is not supported in exec mode', true);
    const rendered = planReportFlow(messages, CODEX);
    assert.equal(rendered.kind, 'final');
    assert.match(rendered.answer, multi);
  });
}
