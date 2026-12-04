// Issue #1668: "Составь отчёт об ошибке", "Отчёт об ошибке" and "Отправь отчёт
// об ошибке" all ask for a Formal AI bug report, in every supported language;
// a question about bug reports, or a bug report in a file, does not.
// Twin of `report_document_phrases_ask_for_a_bug_report_in_five_languages`
// in rust/tests/unit/grounded_local_action.rs.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { parseChatMessage } from '../../../../js/server/chat-request.mjs';
import { isReportIntent, planReportFlow } from '../../../../js/agentic/report_issue.mjs';

export const REPORT_DOCUMENT_PROMPTS = [
  'Составь отчёт об ошибке', 'Отчёт об ошибке', 'Отправь отчёт об ошибке', 'Составь отчет об ошибке.',
  'Compose a bug report', 'Bug report', 'Send a bug report', 'Write a bug report',
  'बग रिपोर्ट बनाओ', 'बग रिपोर्ट', 'बग रिपोर्ट भेजो', 'त्रुटि रिपोर्ट', 'समस्या रिपोर्ट करें',
  '写一份错误报告', '错误报告', '发送错误报告',
  'Redacta un informe de error', 'Informe de error', 'Envía un informe de error', 'Reporte de errores',
];

export const NOT_REPORT_PROMPTS = [
  'What is a bug report?', 'Что такое отчёт об ошибке?', 'समस्या रिपोर्ट क्या है?',
  '什么是错误报告？', '¿Qué es un informe de error?',
  'Read the error report in log.txt', 'Write a function that fixes the problem',
  'Напиши функцию, которая разбирает отчёт об ошибке из журнала сборки',
  'Как пользоваться OBS для записи видео с экрана компьютера?', 'Составь план поездки',
  // A path or an identifier is no report verb or subject: normalization read
  // these as "report" and "github" (sub-agent task value-question).
  'What is the value of GITHUB_URL_LIMIT in cli_report_form.rs?', 'Show lines 1-5 of report_issue.rs',
  // A report verb left alone once the path is cut out asks for a file.
  'Create sample.txt', 'Создай sample.txt',
];

const user = (content) => parseChatMessage({ role: 'user', content });

before(async () => {
  await installNodeHost(new WorkerHost());
});

describe('issue #1668 report-document phrases', () => {
  it('ask for a Formal AI bug report in en, ru, hi, zh and es', () => {
    for (const prompt of REPORT_DOCUMENT_PROMPTS) {
      assert.equal(isReportIntent(prompt), true, prompt);
      const plan = planReportFlow([user(prompt)], ['bash', 'websearch', 'webfetch', 'request_user_input']);
      assert.equal(plan?.kind, 'tool_calls', `${prompt}: ${JSON.stringify(plan)}`);
      assert.equal(plan.calls[0].tool, 'request_user_input', prompt);
    }
  });

  it('a question about bug reports, or one in a file, is not a report request', () => {
    for (const prompt of NOT_REPORT_PROMPTS) assert.equal(isReportIntent(prompt), false, prompt);
  });
});
