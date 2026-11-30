// Issue #1668: small coding tasks given to the JavaScript Formal AI as a
// sub-agent (experiments/formal_ai_subagent/issue-1668-tasks.mjs) that failed
// at first. Each case pins the planner decision that was wrong; the Rust twins
// are named next to each case.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { shellCommandForTask } from '../../../../js/agentic/shell_command.mjs';

let planner;

before(async () => {
  await installNodeHost(new WorkerHost());
  planner = await import('../../../../js/agentic/planner.mjs');
});

const AGENT_TOOLS = ['read', 'edit', 'write', 'bash'];

/** The single call a planned step makes. */
function onlyCall(plan) {
  assert.equal(plan && plan.kind, 'tool_calls', JSON.stringify(plan));
  assert.equal(plan.calls.length, 1);
  return plan.calls[0];
}

/** Record `call` as made and answered with `result`. */
function pushResult(messages, id, call, result) {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: call.tool, arguments: call.arguments } }] });
  messages.push({ role: 'tool', tool_call_id: id, name: call.tool, content: result });
}

/** The call planned once `task` read `path` and got `source`. */
async function stepAfterRead(task, source) {
  const messages = [{ role: 'user', content: task }];
  const read = onlyCall(await planner.planChatStep(messages, AGENT_TOOLS));
  assert.equal(read.tool, 'read', task);
  pushResult(messages, 'read_source', read, source);
  return planner.planChatStep(messages, AGENT_TOOLS);
}

describe('issue #1668 sub-agent tasks', () => {
  // Twin: `a_joiner_and_a_prose_clause_end_an_unquoted_command` in
  // rust/tests/integration/issue_749_shell_routing.rs.
  it('run-test: a joiner followed by a prose clause ends an unquoted command', () => {
    assert.equal(shellCommandForTask('Run node --test probe.test.mjs and tell me whether it passes.'),
      'node --test probe.test.mjs');
    assert.equal(shellCommandForTask('Run cargo test then tell me what it printed'), 'cargo test');
    // A joiner inside the command's own arguments stays: no prose clause follows it.
    assert.equal(shellCommandForTask('execute echo salt and pepper'), 'echo salt and pepper');
    // Quotes and shell operators are the shell's syntax.
    assert.equal(shellCommandForTask("Run echo 'a and tell me it all' && ls"), "echo 'a and tell me it all' && ls");
  });

  // Twin: `unquoted_code_identifiers_after_an_occurrence_cue_are_replaced_everywhere`
  // in rust/tests/unit/agentic-coding/issue_848_coding_ladder.rs.
  it('replace-all-identifier: unquoted code identifiers after an occurrence cue are replaced everywhere', async () => {
    const source = 'const CODE_FENCE: &str = "```";\nlet a = CODE_FENCE;\nlet b = CODE_FENCE;\n';
    for (const task of ['Replace every occurrence of CODE_FENCE with MARKDOWN_FENCE in form.rs.',
      'Replace all occurrences of CODE_FENCE with MARKDOWN_FENCE in form.rs']) {
      const rewrite = onlyCall(await stepAfterRead(task, source));
      assert.equal(JSON.parse(rewrite.arguments).command,
        "perl -pi -e 's/\\bCODE_FENCE\\b/MARKDOWN_FENCE/g' -- form.rs", task);
    }
  });
});
