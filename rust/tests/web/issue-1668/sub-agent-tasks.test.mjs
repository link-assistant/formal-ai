// Issue #1668: small coding tasks given to the JavaScript Formal AI as a
// sub-agent (experiments/formal_ai_subagent/issue-1668-tasks.mjs) that failed
// at first. Each case pins the planner decision that was wrong; the Rust twins
// are named next to each case.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import { shellCommandForTask } from '../../../../js/agentic/shell_command.mjs';

before(async () => {
  await installNodeHost(new WorkerHost());
});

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
});
