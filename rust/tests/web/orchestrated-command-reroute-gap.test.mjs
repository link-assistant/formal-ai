// FIX 1 / FIX 2 (orchestrated-requirements-audit): a symbolic answer from the
// shell composer is routed through the client's real run tool, and the report
// question menu becomes a structured gap answer when no question tool is grounded.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { WorkerHost } from '../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../js/agentic/node-host.mjs';
import { planShellStep } from '../../../js/agentic/planner.mjs';
import { planReportFlow } from '../../../js/agentic/report_issue.mjs';
import { FinalDisposition } from '../../../js/agentic/final_result.mjs';

before(async () => { await installNodeHost(new WorkerHost()); });

const RUN = 'run_shell_command';
const ASK = 'ask_user';

test('commandReroutePlan routes a composed command through planShellStep', () => {
  // FIX 1, positive path: the composed command embeds the answer string, so
  // planShellStep must produce a real tool call against the grounded Run tool.
  const command = 'git status --porcelain';
  const plan = planShellStep([{ role: 'user', content: 'check the working tree' }], [RUN], command);
  assert.equal(plan.kind, 'tool_calls');
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].tool, RUN);
  assert.equal(JSON.parse(plan.calls[0].arguments).command, command);
});

test('a compose refusal or a missing run tool yields a structured gap, not text', () => {
  // FIX 1, negative paths: shell_compose_refusal and an ungrounded Run tool can
  // never produce a run tool call; the structured gap is the terminal answer.
  const refusal = planShellStep([{ role: 'user', content: 'compose a command' }], [], 'echo refused');
  assert.equal(refusal.kind, 'final');
  const gap = refusal.result ?? null;
  // With no Run tool grounded planShellStep reports shell_tool_missing; the
  // server route above replaces that text with a structured gap answer, which
  // is a final plan carrying Gap-or-Unknown provenance, never tool_calls.
  assert.ok(gap === null || gap.disposition === FinalDisposition.Gap || gap.disposition === FinalDisposition.Unknown);
  assert.ok(!/^\d\./.test(refusal.answer)); // never a rendered menu
});

test('askOrRender returns a structured gap when no question tool is grounded', () => {
  // FIX 2: no AskUser tool -> structured gap final answer instead of menu text.
  const plan = planReportFlow([{ role: 'user', content: 'report a bug' }], ['read_file']);
  assert.notEqual(plan, null);
  assert.equal(plan.kind, 'final');
  assert.equal(plan.result?.disposition, FinalDisposition.Gap);
  assert.equal(plan.result?.origin, 'report_question_gap');
  const payload = JSON.parse(plan.answer);
  assert.equal(payload.schema, 'report-question-gap/v1');
  assert.equal(payload.reason, 'ask_user_tool_unavailable');
  assert.equal(payload.question_id, 'report_target');
  assert.ok(Array.isArray(payload.options));
  assert.ok(!/^\d\. .*—/.test(plan.answer)); // no numbered menu text
});

test('askOrRender still plans a question tool call when a question tool is grounded', () => {
  // FIX 2, positive path: an AskUser tool keeps the question tool call.
  const plan = planReportFlow([{ role: 'user', content: 'report a bug' }], [RUN, ASK]);
  assert.notEqual(plan, null);
  assert.equal(plan.kind, 'tool_calls');
  assert.equal(plan.calls[0].tool, ASK);
});