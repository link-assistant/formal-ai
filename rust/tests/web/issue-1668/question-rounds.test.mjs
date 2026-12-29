// Issue #1668 (shot 07): Codex takes one question per `request_user_input`
// call (the single-select fallback), so the report flow asks in rounds, and
// every round repeated "Задам пару коротких вопросов, чтобы всё сделать
// правильно." Only the first question round of a user turn says it now.
// Twin of `a_later_question_round_repeats_no_intro` in
// rust/tests/unit/protocol/issue_1668_question_rounds.rs.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { chatCompletionFromPlan, responseFromPlan } from '../../../../js/server/agentic.mjs';
import { turnActionNarration } from '../../../../js/agentic/narration.mjs';
import { planReportFlow } from '../../../../js/agentic/report_issue.mjs';

const PROMPT = 'Отправь отчёт об ошибке';
const INTRO = 'Задам пару коротких вопросов, чтобы всё сделать правильно.';
const ASK = { tool: 'request_user_input', arguments: JSON.stringify({ questions: [{ question: 'Какой контекст включить в задачу GitHub?' }] }) };
const TOOLS = [
  { type: 'function', function: { name: 'request_user_input', parameters: { type: 'object' } } },
  { type: 'function', function: { name: 'exec_command', parameters: { type: 'object' } } },
];
const PLAN = { kind: 'tool_calls', calls: [ASK] };

function askedOnce(question) {
  return [
    { role: 'user', content: PROMPT },
    { role: 'assistant', content: INTRO, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'request_user_input', arguments: question } }] },
    { role: 'tool', tool_call_id: 'call_1', name: 'request_user_input', content: 'Задача GitHub (рекомендуется)' },
  ];
}

before(async () => {
  await installNodeHost(new WorkerHost());
});

describe('issue #1668 question rounds', () => {
  it('the first question round of a turn says the intro', () => {
    const request = { tools: TOOLS, messages: [{ role: 'user', content: PROMPT }] };
    const chat = chatCompletionFromPlan({}, request, PROMPT, PLAN, 0);
    assert.equal(chat.choices[0].message.content, INTRO);
    const response = responseFromPlan({}, request, request, PROMPT, PLAN, 0);
    assert.equal(response.output[0].type, 'message');
    assert.equal(response.output[0].content[0].text, INTRO);
  });

  it('a later question round in the same turn repeats no intro', () => {
    const request = { tools: TOOLS, messages: askedOnce('{}') };
    const chat = chatCompletionFromPlan({}, request, PROMPT, PLAN, 0);
    assert.equal(chat.choices[0].message.content, '');
    assert.equal(chat.choices[0].message.tool_calls[0].function.name, 'request_user_input');
    const response = responseFromPlan({}, request, request, PROMPT, PLAN, 0);
    assert.deepEqual(response.output.map((item) => item.type), ['function_call']);
  });

  it('a new user turn, or a non-question step, still narrates', () => {
    const nextTurn = [...askedOnce('{}'), { role: 'assistant', content: 'Готово.' }, { role: 'user', content: PROMPT }];
    const chat = chatCompletionFromPlan({}, { tools: TOOLS, messages: nextTurn }, PROMPT, PLAN, 0);
    assert.equal(chat.choices[0].message.content, INTRO);
    const run = [{ tool: 'exec_command', arguments: JSON.stringify({ cmd: 'ls' }) }];
    assert.notEqual(turnActionNarration('List the files', run, ['request_user_input']), '');
  });
});

// Shots 02 and 12: the question chip read the English "Report" in a Russian
// dialog. The header is a localized response like the question itself.
describe('issue #1668 report question header', () => {
  it('labels the question chip in the dialog language', () => {
    const prompts = { en: 'Report a bug', ru: PROMPT, es: 'Envía un informe de error' };
    const headers = { en: 'Report', ru: 'Отчёт', es: 'Informe' };
    for (const [language, prompt] of Object.entries(prompts)) {
      for (const tools of [['AskUserQuestion', 'Bash'], ['question', 'bash'], ['request_user_input', 'exec_command']]) {
        const plan = planReportFlow([{ role: 'user', content: prompt }], tools);
        const [question] = JSON.parse(plan.calls[0].arguments).questions;
        assert.equal(question.header, headers[language], `${language} via ${tools[0]}`);
      }
    }
  });
});
