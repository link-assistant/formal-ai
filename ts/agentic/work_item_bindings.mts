// Literal repository edges only. Neither commands nor text from fetched pages
// can become executable instructions or authorize a write.
import { boundaryCandidateObservations, planBoundaryCandidateEffect } from './work_item_boundary_candidate.mjs';
import { sha256Hex } from './crate/source_fetch.mjs';

export function workflowAudit(task) {
  return /\b(?:all|every|other|multiple|listed)\b[^.\n]{0,64}\bworkflows?\b/iu.test(task);
}

const local = path => /^[\w.-]+(?:\/[\w.-]+)*$/u.test(path)
  && path.split('/').every(part => !['.', '..', '.git', 'node_modules'].includes(part));
const docker = /(?:^|\/)Dockerfile(?:\.[\w.-]+)?$/u;
const build = /\.(?:ya?ml|sh|bash)$/u;
const script = /\.(?:mjs|cjs|js|py|sh|bash)$/u;
export const scriptInput = (owner, path) => !docker.test(owner) && script.test(path);

/** Only expand complete build inputs. Preserve the checkout side of COPY,
 * never an absolute in-image path. Keep published locks separate. */
export function buildBindings(path, source) {
  const edges = new Set(), locks = [];
  let truncated = false;
  if (!build.test(path) && !docker.test(path)) return { edges, locks, truncated };
  // A second checkout has its own source tree. Its scripts cannot be
  // resolved against the primary workspace.
  const checkouts = [];
  if (/\.ya?ml$/u.test(path)) {
    for (const step of source.split(/^ *- +/gmu)) {
      if (!/\buses: *actions\/checkout@/u.test(step) || !/^ +repository:/mu.test(step)) continue;
      const prefix = /^ +path: *['"]?(?:\.\/)?([\w./-]+)/mu.exec(step)?.[1];
      if (prefix) checkouts.push(prefix.replace(/\/$/u, '') + '/');
    }
  }
  const add = value => {
    const target = value.replace(/^\.\//u, '');
    if (edges.size >= 64) {
      truncated = true;
      return;
    }
    if (checkouts.some(prefix => target.startsWith(prefix))) return;
    if (local(target) && (build.test(target) || script.test(target) || docker.test(target) || /(?:^|\/)Cargo\.lock$/u.test(target))) edges.add(target);
  };
  for (const raw of source.replace(/\\\r?\n/gu, ' ').split('\n')) {
    const line = raw.trim().split(/(?:^|\s)#/u)[0];
    if (!line) continue;
    if (docker.test(path) && /^COPY\s/iu.test(line) && !/--from[= ]/u.test(line)) {
      for (const token of line.split(/\s+/u).slice(1, -1)) add(token);
    }
    const file = /^(?:-\s*)?(?:(?:file|dockerfile):\s*['"]?([^\s'"]+)|uses:\s*['"]?(\.\/[^\s'"]+))['"]?$/u.exec(line);
    if (file) add(file[1] ?? file[2]);
    const command = line.replace(/^(?:-\s*)?(?:run:|RUN)\s*/u, '');
    if (/^docker\s+(?:buildx\s+)?build\b/u.test(command)) {
      const explicit = /\s(?:-f|--file)[= ]+['"]?([^\s'"]+)/u.exec(command);
      if (explicit) add(explicit[1]);
      else if (/\s\.\/?$/u.test(command)) add('Dockerfile');
    }
    for (const call of command.matchAll(/(?:^|&&\s*|;\s*)(?:(?:bash|sh|node|python3?|source)\s+['"]?([.\w/-]+\.(?:sh|bash|mjs|cjs|js|py))|['"]?([.\w/-]+\/[\w.-]+\.(?:sh|bash|mjs|cjs|js|py)))['"]?(?:\s|$)/gu)) add(call[1] ?? call[2]);
    if (/(?:^|&&\s*|;\s*)cargo\s+install\b/u.test(command) && /\s--locked\b/u.test(command)) {
      const directory = /\s--path[= ]+['"]?([^\s'"]+)/u.exec(command)?.[1]?.replace(/\/$/u, '').replace(/^\.\//u, '');
      const lock = directory === '.' ? 'Cargo.lock' : directory && local(directory) ? directory + '/Cargo.lock' : null;
      if (lock) add(lock);
      if (locks.length < 16 && !locks.includes(lock)) locks.push(lock);
    }
  }
  return { edges, locks, truncated };
}

// Cargo audit reports the crate, version and finding on consecutive lines.
// Preserve that grouping even with ANSI colours and CI timestamps.
export function cargoWarnings(text) {
  if (!/\byanked\b/iu.test(text)) return [];
  return text.replace(/(?:\x1b|\^\[)\[[0-9;]*m/gu, '')
    .replace(/^.*?\bCrate:[ \t]+([\w-]+)[ \t]*\r?\n.*?\bVersion:[ \t]+([\w.-]+)[ \t]*\r?\n.*?\bWarning:[ \t]+yanked\b/gmu, '$1@$2 yanked')
    .split('\n').filter(line => /\byanked\b/iu.test(line)).slice(0, 16);
}

/** A warning is evidence to check, never proof the installed lock has that version. */
export function lockChecks(warnings, locks, sources) {
  const checks = [];
  for (const line of warnings) {
    const warning = /\b([\w-]+)(?:@|[: ]+v?)(\d+\.\d+\.\d+(?:-[\w.-]+)?)\b/u.exec(line);
    if (!warning) continue;
    const [, name, version] = warning;
    for (const { installer, path } of locks) {
      const source = sources.get(path);
      const packages = source?.split(/^\s*\[\[package\]\]\s*$/gmu).slice(1);
      const found = packages?.some(block => /^name\s*=\s*"([^"]+)"/mu.exec(block)?.[1] === name
        && /^version\s*=\s*"([^"]+)"/mu.exec(block)?.[1] === version);
      checks.push({ kind: 'locked-package', installer, path, name, version, status: !packages?.length ? 'pending' : found ? 'passed' : 'failed' });
      if (checks.length === 16) return checks;
    }
  }
  return checks;
}

const testPath = /(?:^|\/)(?:tests?|specs?)\/|\.(?:test|spec)\./u;
export function interfacePlans(requirements, sources, targets) {
  const plans = [];
  for (const { text, status, span } of requirements) {
    if (status !== 'unbound') continue;
    const request = /^(?:please\s+)?(?:create|add|introduce|implement|define|extract)\s+(?:(?:a|an|new|shared|common|[a-z]+\s+builder|function|helper|builder|interface|called|named)\s+)*(?:`([a-z][a-zA-Z0-9_]+)`|\b([a-z][a-zA-Z0-9_]+)\s*\()/iu.exec(text);
    if (!request) continue;
    const name = request[1] ?? request[2];
    const definition = new RegExp('\\b(?:function|fn|def|const|let|var|class)\\s+' + name + '\\b', 'u');
    if (plans.some(plan => plan.name === name) || [...sources.values()].some(source => definition.test(source))) continue;
    const callers = [...sources.keys()].filter(path => targets.some(target => target === path || path.endsWith('/' + target)) && !testPath.test(path) && /\.(?:[cm]?[jt]s|py|rs)$/u.test(path));
    if (!callers.length) continue;
    const named = callers.filter(path => text.includes(path.split('/').at(-1)));
    if (named.length) callers.splice(0, callers.length, ...named);
    const tests = targets.filter(path => testPath.test(path));
    if (!tests.length) tests.push(callers[0].replace(/(\.[^.]+)$/u, '.test$1'));
    plans.push({ kind: 'create-interface', name, span, callers, tests, status: 'planned' });
    if (plans.length === 8) break;
  }
  return plans;
}

// Only an affirmative, self-contained obligation naming the exact local file
// and both literals can authorize an effect. Do not execute code from a citation.
export function independentEdit(requirements, sources, messages, tools, task, checks) {
  const candidates = [];
  for (const { text, status, span } of requirements) {
    if (status !== 'unbound') continue;
    const clause = /^(?:Please )?[Ii]n `?([\w/-]+(?:\.[\w-]+)+)`?,? replace `([^`\n]+)` with `([^`\n]+)`\.?$/u.exec(text);
    if (!clause) continue;
    const [, path, oldText, newText] = clause;
    if (checks.some(check => check.status !== 'passed' && (path === check.path || path === check.installer || docker.test(path)))) continue;
    if (!sources.has(path) || !local(path) || oldText === newText) continue;
    const receipt = boundaryCandidateObservations({ owner: path, target: path }, messages).get(path);
    if (!receipt?.complete || receipt.error !== null || typeof receipt.source !== 'string') continue;
    const before = receipt.source;
    if (before.indexOf(oldText) < 0 || before.indexOf(oldText) !== before.lastIndexOf(oldText)) continue;
    const after = before.replace(oldText, () => newText);
    candidates.push({ kind: 'replace', path, span, before, after, beforeIdentity: sha256Hex(before), afterIdentity: sha256Hex(after), noOp: false });
  }
  if (candidates.length !== 1) return null;
  const candidate = candidates[0];
  const { kind, path, span, beforeIdentity, afterIdentity } = candidate;
  return { view: { kind, path, span, beforeIdentity, afterIdentity }, ...planBoundaryCandidateEffect(candidate, messages, tools, task) };
}
