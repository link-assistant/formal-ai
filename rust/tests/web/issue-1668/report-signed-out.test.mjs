// Issue #1668 (shot-07): `formal-ai report create-issue` ran in Codex with a
// signed-out `gh`. The gist upload failed first, main printed a Debug-quoted
// `Error: "…\nAlternatively…"`, and the reply echoed that English text under
// "Не удалось создать задачу на GitHub.". The command now prints a prefilled
// issue form instead, and the reply links it in the dialog language.
import test from 'node:test';
import assert from 'node:assert/strict';
import {installNodeHost} from '../../../../js/agentic/node-host.mjs';
import {WorkerHost} from '../../../../js/server/worker-host.mjs';
import {planReportFlow} from '../../../../js/agentic/report_issue.mjs';
await installNodeHost(new WorkerHost({WebAssembly:{instantiate(){throw Error('LocalWasmExecutionForbidden');},compile(){throw Error('LocalWasmExecutionForbidden');}}}));

const FORM = 'https://github.com/link-assistant/formal-ai/issues/new?title=Report&body=%23%23+Request';
const SIGNED_OUT = [
  'Process exited with code 1', 'Output:', FORM,
  'Error: GitHub CLI is not signed in, so the issue was not filed. Open the prefilled issue form printed above to submit it; the complete report is at /tmp/formal-ai-report/body.md. To file issues directly, run `gh auth login` or set GH_TOKEN.',
].join('\n');
const call = (id, planned) => ({id, type: 'function', function: {name: planned.tool, arguments: planned.arguments}});
function answer(messages, planned, content, failed = false) {
  const toolCall = call('step-' + messages.length, planned);
  messages.push({role: 'assistant', content: '', tool_calls: [toolCall]},
    {role: 'tool', name: toolCall.function.name, tool_call_id: toolCall.id, content, is_error: failed});
}

/** Run the flow with the text fallback; every step succeeds except create-issue. */
function reportWithSignedOutGh(turns) {
  const messages = turns.map((content, index) => ({role: index % 2 ? 'assistant' : 'user', content}));
  const ask = planReportFlow(messages, ['Bash']);
  messages.push({role: 'assistant', content: ask.answer}, {role: 'user', content: '1, 2, 3, 4'});
  for (let step = 0; step < 6; step += 1) {
    const plan = planReportFlow(messages, ['Bash']);
    if (plan.kind === 'final') return plan.answer;
    const {command} = JSON.parse(plan.calls[0].arguments);
    if (command.startsWith('formal-ai report create-issue')) answer(messages, plan.calls[0], SIGNED_OUT, true);
    else answer(messages, plan.calls[0], 'ok: /tmp/formal-ai-export.x/formal-ai-' + step + '.lino');
  }
  throw new Error('the report flow did not finish');
}

const DIALOGS = [
  {language: 'en', turns: ['How to sleep?', "I don't know.", 'Report a bug'], reply: /^GitHub CLI is not signed in, so the issue was not filed\./u},
  {language: 'ru', turns: ['Как какать?', 'Не знаю.', 'Отправь отчёт об ошибке'], reply: /^GitHub CLI не авторизован, поэтому задача не создана\./u},
  {language: 'hi', turns: ['कैसे सोएं?', 'मुझे नहीं पता।', 'समस्या की रिपोर्ट करें'], reply: /^GitHub CLI में साइन इन नहीं है/u},
  {language: 'zh', turns: ['怎么睡觉？', '我不知道。', '报告这个错误'], reply: /^GitHub CLI 未登录/u},
  {language: 'es', turns: ['¿Cómo dormir?', 'No lo sé.', 'Reporta este error'], reply: /^GitHub CLI no tiene una sesión iniciada/u},
];
for (const {language, turns, reply} of DIALOGS) {
  test(`a signed-out gh yields the prefilled issue form in ${language}`, () => {
    const final = reportWithSignedOutGh(turns);
    assert.match(final, reply);
    assert.ok(final.includes(FORM), final);
    assert.doesNotMatch(final, /```|Process exited|Error:|\\n|Alternatively/u, 'no raw error dump');
  });
}
