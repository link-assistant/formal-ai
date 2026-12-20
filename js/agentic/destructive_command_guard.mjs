// Destructive-command guardrail: the last gate before a composed shell
// command becomes a real run_shell_command tool call.
//
// The agent's shell commands are composed in js/agentic/shell_command.mjs and
// dispatched through planShellStep in js/agentic/planner.mjs. A composed
// command that removes files or directories (`rm`, `rm -rf`, `unlink`,
// `del`, `erase`, `rmdir`, `Remove-Item`), forcibly rewrites remote history
// (`git push --force`, `-f`, `+refspec`, `--delete`), or wipes a tree
// (`find … -delete`, `truncate`, `shred`) must not execute unless an
// explicit destructive grant is present — the guardrail twin of the seeded
// `destructive_action_requires_confirmation` policy gate (rust/src/solver_handlers/policy_gates.rs).

const DESTRUCTIVE_PROGRAMS = new Set([
  'rm', 'rmdir', 'unlink', 'del', 'erase', 'shred', 'srm', 'wipe',
  'remove-item', 'clear-recycle-bin',
]);

const DESTRUCTIVE_FIND_ACTIONS = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir']);

// Explicit grant markers: an environment-style grant, or a request that
// states a policy allowing removal.
const GRANT_MARKERS = ['FORMAL_AI_DESTRUCTIVE_COMMAND_GRANT', 'destructive-command-grant'];

/**
 * Whether the guard is explicitly granted. Grants come only from an
 * environment variable or an explicit marker inside the conversation, never
 * from the command text itself.
 */
export function destructiveCommandGranted(environment = process.env) {
  for (const marker of GRANT_MARKERS) {
    const value = environment?.[marker];
    if (typeof value === 'string' && value.trim().toLowerCase() === 'true') return true;
  }
  return false;
}

/** Split a command line into words, honoring single and double quotes. */
function commandWords(command) {
  const words = [];
  let current = '';
  let quoted = false;
  let quoteCharacter = '';
  let started = false;
  for (const character of command) {
    if (quoted) {
      if (character === quoteCharacter) { quoted = false; continue; }
      current += character;
      started = true;
      continue;
    }
    if (character === "'" || character === '"') { quoted = true; quoteCharacter = character; started = true; continue; }
    if (/\s/.test(character)) {
      if (started) { words.push(current); current = ''; started = false; }
      continue;
    }
    if (character === ';') {
      if (started) { words.push(current); current = ''; started = false; }
      continue;
    }
    current += character;
    started = true;
  }
  if (started) words.push(current);
  return words;
}

/** Normalize a program token: basename, lowercased, without `.exe`. */
function programName(word) {
  const slash = Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\'));
  let name = slash >= 0 ? word.slice(slash + 1) : word;
  name = name.toLowerCase();
  if (name.endsWith('.exe')) name = name.slice(0, -4);
  return name;
}

/** `git push --force`, `-f`, `--force-with-lease` aside: force flags or `+refspec`. */
function isForcefulGitPush(words) {
  const name = programName(words[0] ?? '');
  if (name !== 'git') return false;
  let pushing = false;
  for (let index = 1; index < words.length; index += 1) {
    const word = words[index];
    const lower = word.toLowerCase();
    if (lower === 'push') { pushing = true; continue; }
    if (!pushing) continue;
    if (lower === '-f' || lower === '--force' || lower === '--force-with-lease' || lower === '-force') return true;
    if (lower === '--delete') return true;
    if (word.startsWith('+')) return true;
    if (lower.startsWith('-') && /^-[^-]*f[^-]*$/.test(lower)) return true;
  }
  return false;
}

/** Whether any segment of the command line is a destructive removal. */
export function isDestructiveCommand(command) {
  const words = commandWords(command);
  if (words.length === 0) return false;
  for (let start = 0; start < words.length; start += 1) {
    const name = programName(words[start]);
    if (DESTRUCTIVE_PROGRAMS.has(name)) {
      // `rm` with only options and no operand (e.g. `rm --help`) is harmless;
      // anything with a path operand removes something.
      if (name === 'rm' || name === 'unlink' || name === 'rmdir' || name === 'del'
          || name === 'erase' || name === 'shred' || name === 'srm' || name === 'wipe'
          || name === 'remove-item' || name === 'clear-recycle-bin') {
        const operands = words.slice(start + 1).filter((word) => !word.startsWith('-'));
        if (operands.length > 0) return true;
        continue;
      }
      return true;
    }
    if (name === 'find' || name === 'locate') {
      if (words.slice(start + 1).some((word) => DESTRUCTIVE_FIND_ACTIONS.has(word.toLowerCase()))) return true;
    }
    if (name === 'truncate') return true;
    if (name === 'git' && isForcefulGitPush(words.slice(start))) return true;
  }
  return false;
}

/**
 * Guard entry point: `{ allowed: true }` when the command is safe or a
 * destructive grant is active; `{ allowed: false, reason }` otherwise. The
 * reason names the guardrail so callers log and answer honestly.
 */
export function guardDestructiveCommand(command, environment = process.env) {
  if (typeof command !== 'string' || command.trim() === '') {
    return { allowed: true };
  }
  if (!isDestructiveCommand(command)) return { allowed: true };
  if (destructiveCommandGranted(environment)) {
    return { allowed: true, granted: true };
  }
  return { allowed: false, reason: 'policy:destructive_command_blocked' };
}