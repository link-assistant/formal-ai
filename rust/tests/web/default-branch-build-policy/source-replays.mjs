import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

export const nativeLibraryFilters = [
  'solver_unknown_reasoning::tests::',
  'solver_helpers::code::javascript_program_tests::',
  'rule_interpreter::parser::reference_list_tests::',
  'solver_synthesis::parent_tests::',
  'client_integrations::tests::',
  'links_format::tests::',
  'agentic_coding::work_item_evidence::tests::',
  'calculation_word_problem::tests::',
  'coding::composition::tests::',
  'entity_resolution::tests::',
  'meta_reasoner::answer::tests::',
  'program_skill_gap::tests::',
  'protocol_memory::tests::',
  'memory::bundle::seed_byte_roundtrip_tests::',
  'seed::meanings::parse::tests::',
  'solver_dispatch::tests::',
  'solver_handler_how_synthesis::tests::',
  'solver_handlers::shell_command_compose::tests::',
  'telegram::reply_parts_tests::',
];
export const nativeLibraryCommandLines = [
  'cargo test --manifest-path rust/Cargo.toml --locked --lib -- --test-threads=1 \\',
  ...nativeLibraryFilters.map((filter, index) =>
    '  ' + filter + (index + 1 < nativeLibraryFilters.length ? ' \\' : ' || regression_status=$?')),
];
export const phpFollowupCommand = 'cargo test --manifest-path rust/Cargo.toml --locked --test integration issue_461_php_followup::russian_capabilities_follow_up_can_request_php_hello_world -- --exact --test-threads=1 || regression_status=$?';

export function assertNativeSourceReplays(shell) {
  // Try each target once and retain a nonzero status after a sibling fails.
  // Every case runs the actual workflow shell body.
  const directory = mkdtempSync(join(tmpdir(), 'native-replay-failures-'));
  try {
    const stub = join(directory, 'cargo');
    writeFileSync(stub, [
      '#!/bin/sh',
      'printf "%s\\n" "$*" >> "$REPLAY_CALLS"',
      'case "$*" in',
      '  *"--lib -- "*) exit "$REPLAY_LIBRARY_STATUS";;',
      '  *"--test any_language "*) exit "$REPLAY_SPANISH_STATUS";;',
      '  *"--test integration issue_461_php_followup::"*) exit "$REPLAY_PHP_STATUS";;',
      '  *) exit 99;;',
      'esac',
      '',
    ].join('\n'), {mode: 0o755});
    const statusNames = ['LIBRARY', 'SPANISH', 'PHP'];
    const allPass = statusNames.map(() => 0);
    const failures = statusNames.map((_, failed) => allPass.map((status, index) => index === failed ? index + 1 : status));
    const allFail = statusNames.map((_, index) => index + 1);
    for (const statuses of [allPass, ...failures, allFail]) {
      const calls = join(directory, `calls-${statuses.join('-')}.txt`);
      const receipts = Object.fromEntries(statusNames.map((name, index) => [`REPLAY_${name}_STATUS`, String(statuses[index])]));
      const result = spawnSync('bash', ['-e', '-c', shell], {encoding:'utf8', timeout:5000,
        env:{...process.env, PATH:directory+':'+process.env.PATH, REPLAY_CALLS:calls, ...receipts}});
      assert.equal(result.status, statuses.findLast(Boolean) ?? 0, result.stderr);
      const commands = readFileSync(calls, 'utf8').trim().split('\n');
      assert.equal(commands.length, statusNames.length);
      assert.deepEqual(commands[0].split(' '), [
        'test', '--manifest-path', 'rust/Cargo.toml', '--locked', '--lib', '--',
        '--test-threads=1', ...nativeLibraryFilters,
      ]);
      assert.match(commands.at(-2), /--test any_language/u);
      assert.match(commands.at(-1), /--test integration issue_461_php_followup::/u);
    }
  } finally { rmSync(directory, {recursive:true, force:true}); }
}
