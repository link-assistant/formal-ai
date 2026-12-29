// Probe isReportIntent on the issue #1668 phrases in all five languages.
import { isReportIntent } from '../../js/agentic/report_issue.mjs';
import { installNodeHost } from '../../js/agentic/node-host.mjs';
import { WorkerHost } from '../../js/server/worker-host.mjs';
await installNodeHost(new WorkerHost());
const positives = [
  'Составь отчёт об ошибке', 'Отчёт об ошибке', 'Отправь отчёт об ошибке', 'Составь отчет об ошибке.', 'отчёт об ошибке',
  'Compose a bug report', 'Bug report', 'Send a bug report', 'Write a bug report', 'Error report',
  'बग रिपोर्ट बनाओ', 'बग रिपोर्ट', 'बग रिपोर्ट भेजो', 'त्रुटि रिपोर्ट',
  '写一份错误报告', '错误报告', '发送错误报告', '生成错误报告',
  'Redacta un informe de error', 'Informe de error', 'Envía un informe de error', 'Reporte de errores',
];
const negatives = [
  'Write a function that fixes the problem', 'What is a bug report?', 'Что такое отчёт об ошибке?',
  'Как пользоваться OBS для записи видео с экрана компьютера?', 'Составь план поездки', 'Напиши функцию сортировки',
  '什么是错误报告？', '¿Qué es un informe de error?', 'Read the error report in log.txt',
];
let bad = 0;
for (const p of positives) { const r = isReportIntent(p); if (!r) bad++; console.log(r ? 'ok  ' : 'MISS', '+', p); }
for (const p of negatives) { const r = isReportIntent(p); if (r) bad++; console.log(!r ? 'ok  ' : 'FP  ', '-', p); }
console.log('wrong:', bad);
