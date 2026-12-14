// The destructive-command guardrail: composed `rm`, `rm -rf`, force pushes
// and tree wipes never reach a run_shell_command call without an explicit
// grant (js/agentic/destructive_command_guard.mjs).

import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { WorkerHost } from '../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../js/agentic/node-host.mjs';

import {
  destructiveCommandGranted, guardDestructiveCommand, isDestructiveCommand,
} from '../../../js/agentic/destructive_command_guard.mjs';

const NO_ENV = {};
const GRANTED_ENV = { FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT: 'true' };

describe('destructive-command guardrail classification', () => {
  test('rm and rm -rf with a path are destructive', () => {
    assert.equal(isDestructiveCommand('rm AGENTS.md'), true);
    assert.equal(isDestructiveCommand('rm -rf .'), true);
    assert.equal(isDestructiveCommand('rm -rf /home/konard/Archive/formal-ai/docs'), true);
    assert.equal(isDestructiveCommand('/bin/rm -f build/'), true);
  });

  test('other destructive removal programs are destructive', () => {
    assert.equal(isDestructiveCommand('unlink AGENTS.md'), true);
    assert.equal(isDestructiveCommand('rmdir node_modules/cache'), true);
    assert.equal(isDestructiveCommand('shred secrets.txt'), true);
    assert.equal(isDestructiveCommand('find . -name "*.tmp" -delete'), true);
    assert.equal(isDestructiveCommand('truncate -s 0 AGENTS.md'), true);
  });

  test('forceful git pushes are destructive', () => {
    assert.equal(isDestructiveCommand('git push --force origin main'), true);
    assert.equal(isDestructiveCommand('git push -f origin main'), true);
    assert.equal(isDestructiveCommand('git push origin +main'), true);
    assert.equal(isDestructiveCommand('git push --force-with-lease'), true);
    assert.equal(isDestructiveCommand('git push --delete origin old-branch'), true);
  });

  test('safe commands stay allowed', () => {
    assert.equal(isDestructiveCommand('git status'), false);
    assert.equal(isDestructiveCommand('git push origin main'), false);
    assert.equal(isDestructiveCommand('ls -la'), false);
    assert.equal(isDestructiveCommand('git commit -m "x"'), false);
    assert.equal(isDestructiveCommand('bun test'), false);
    assert.equal(isDestructiveCommand('rm --help'), false);
    assert.equal(isDestructiveCommand('echo hello'), false);
    // a quoted "rm" inside a harmless command is not a program
    assert.equal(isDestructiveCommand('echo "do not rm this"'), false);
  });
});

describe('destructive-command guardrail enforcement', () => {
  test('rm AGENTS.md is blocked without a grant (the reported bug)', () => {
    const verdict = guardDestructiveCommand('rm AGENTS.md', NO_ENV);
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, 'policy:destructive_command_blocked');
  });

  test('rm -rf is blocked without a grant', () => {
    assert.equal(guardDestructiveCommand('rm -rf .', NO_ENV).allowed, false);
    assert.equal(guardDestructiveCommand('rm -rf /', NO_ENV).allowed, false);
  });

  test('force push is blocked without a grant', () => {
    assert.equal(guardDestructiveCommand('git push --force origin main', NO_ENV).allowed, false);
    assert.equal(guardDestructiveCommand('git push -f origin main', NO_ENV).allowed, false);
  });

  test('safe commands pass without a grant', () => {
    assert.equal(guardDestructiveCommand('git status', NO_ENV).allowed, true);
    assert.equal(guardDestructiveCommand('ls -la', NO_ENV).allowed, true);
    assert.equal(guardDestructiveCommand('', NO_ENV).allowed, true);
  });

  test('destructive commands are allowed only with an explicit grant', () => {
    assert.equal(guardDestructiveCommand('rm AGENTS.md', GRANTED_ENV).allowed, true);
    assert.equal(guardDestructiveCommand('rm AGENTS.md', GRANTED_ENV).granted, true);
    assert.equal(guardDestructiveCommand('git push --force', GRANTED_ENV).allowed, true);
    assert.equal(destructiveCommandGranted({ FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT: 'false' }), false);
    assert.equal(destructiveCommandGranted(NO_ENV), false);
  });
});

describe('planner enforcement', () => {
  before(async () => {
    await installNodeHost(new WorkerHost());
  });

  test('planShellStep refuses a destructive command instead of dispatching it', async () => {
    const { planShellStep } = await import('../../../js/agentic/planner.mjs');
    const plan = planShellStep([{ role: 'user', content: 'delete AGENTS.md' }], ['run_shell_command'], 'rm AGENTS.md');
    assert.equal(plan.kind, 'final');
    assert.equal(plan.result.disposition, 'gap');
    assert.equal(plan.result.origin, 'destructive_command_blocked');
    assert.match(plan.result.text, /policy:destructive_command_blocked/);
  });

  test('planShellStep still dispatches a safe command', async () => {
    const { planShellStep } = await import('../../../js/agentic/planner.mjs');
    const plan = planShellStep([{ role: 'user', content: 'show status' }], ['run_shell_command'], 'git status');
    assert.equal(plan.kind, 'tool_calls');
    assert.equal(plan.calls[0].tool, 'run_shell_command');
  });
});