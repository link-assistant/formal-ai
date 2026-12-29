// Add a synthesized function to an existing source module, a test of it to
// its test module, and run the stated command (PR #1188 dogfooding, T1):
//
//   Add a function multiply(a, b) to math.mjs that returns a times b, add a
//   test for it to math.test.mjs, and run node --test to confirm it passes.
//
// Nothing here knows the task. The function is synthesized by the shared
// solver from the clause that states it, in the language the module's
// extension names (the seeded extension table of
// data/seed/page-formalization-rules.lino); the test's expected value is
// computed from the specification itself — the clause after the seeded
// return action, its parameters bound to the contract's sample arguments,
// evaluated by the calculator — never from the synthesized code. The edits
// and the command run through the execution-recipe reroute, so the module
// and the test are written whole after they were read, and the request's
// own command is the verification. Mirrors rust/src/agentic_coding/module_function.rs,
// which synthesizes natively by searching the seeded binary operations
// instead of calling the browser composer.

import { planObservedCallableStep } from './module_function/discovery.mjs';
import { boundReadPaths } from './file_read/ownership.mjs';
import { Capability } from './capability.mjs';
import { toolFor } from './capability_router.mjs';
import { sourceFromAgentReadResult, sourceFromReadResult } from './code_artifact.mjs';
import { planSymbolicCommandReroute, recipeProgressAfterLatestUser } from './command_reroute.mjs';
import { cached, readText, realm, solve } from './host.mjs';
import { planOne, resolvedFinalAnswer, FinalDisposition } from './plan.mjs';
import { renderSeededOutcome } from './code_task.mjs';
import { evidenceWindowStart } from './planner/continuation.mjs';
import { normalizeCommandWord, sentences as sourceRequestSentences } from './shell_command_policy.mjs';
import { failureMessage } from './tool_result.mjs';
import { readArguments, resultForPath } from './workspace_change.mjs';
import { meaningEvidencedIn, mentionsRole, wordsForRole } from './write_lexicon.mjs';
import { findChildValue, parseLinoRoot } from './write_lino.mjs';
import { bareSurfaces, firstActionCueStart, firstActionCueEnd, cleanPathToken, looksLikeFilePath, safeRelativePath, tokens } from './write_request.mjs';
import { unquotedPathTokens } from './positional_edit.mjs';
import { programLanguageBySlug } from './crate/coding_catalog.mjs';
import { normalizePrompt } from './crate/engine.mjs';
import { quotedSegmentSpans, quoteFault } from './crate/normal_markov.mjs';
import { terminalCommandVocabulary } from './crate/seed_terminal_commands.mjs';

const fill = (template, slots) => slots.reduce((text, [slot, value]) => text.split(`{${slot}}`).join(value), template);
const bare = (word) => word.replace(/^[^\p{Alphabetic}\p{N}]+|[^\p{Alphabetic}\p{N}]+$/gu, '').toLowerCase();

/** Mirrors `fn contract`: the function-test contract of `language`, or null. */
export function contract(language) {
  const root = cached('module_function:contracts',
    () => parseLinoRoot(readText('data/meta/function-test-contracts.lino') ?? '').children[0] ?? null);
  return (root?.children || []).find((node) => node.name === 'language' && node.id === language) ?? null;
}

/** The language the seeded extension table names for `path`, or null. */
export function extensionLanguage(path) {
  const table = cached('module_function:extensions', () => {
    const root = parseLinoRoot(readText('data/seed/page-formalization-rules.lino') ?? '').children[0];
    return (root?.children || []).filter((node) => node.name === 'extension')
      .map((node) => [findChildValue(node, 'suffix'), findChildValue(node, 'language')]);
  });
  return table.find(([suffix]) => suffix !== '' && path.endsWith(suffix))?.[1] ?? null;
}

/** The request without its quoted segments. */
function outsideQuotes(request) {
  let outside = '';
  let cursor = 0;
  for (const segment of quotedSegmentSpans(request)) {
    if (segment.start < cursor) continue;
    outside += `${request.slice(cursor, segment.start)} `;
    cursor = segment.end;
  }
  return outside + request.slice(cursor);
}

/** The request's clauses: split at `,` `;` and sentence ends (in any script) outside parentheses. */
function clauses(request) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < request.length; index += 1) {
    const character = request[index];
    if (character === '(') depth += 1;
    else if (character === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (/[\uff0c\uff1b\u3002\uff01\uff1f\u0964]/u.test(character)
      || (/[,;.!?]/u.test(character) && (index + 1 === request.length || /\s/u.test(request[index + 1]))))) {
      out.push(request.slice(start, index));
      start = index + 1;
    }
  }
  out.push(request.slice(start));
  return out.map((clause) => clause.trim()).filter(Boolean);
}

/** `name(a, b)`: the first call-shaped signature whose parameters are identifiers. */
export function signature(text) {
  for (const match of text.matchAll(/([A-Za-z_$][\w$]*)\s*\(([^()]*)\)/gu)) {
    const parameters = match[2].trim() === '' ? [] : match[2].split(',').map((part) => part.trim());
    if (parameters.every((parameter) => /^[A-Za-z_$][\w$]*$/u.test(parameter))) {
      return { name: match[1], parameters, at: match.index };
    }
  }
  return null;
}

/** The marks that end a command's last word: sentence and clause marks in any script. */
const COMMAND_ENDS = /[,;.!?\uff0c\uff1b\u3002\uff01\uff1f\u0964]$/u;
const COMMAND_PEEL = /[,;.!?\uff0c\uff1b\u3002\uff01\uff1f\u0964]+$/u;

/**
 * The command the request's last seeded run verb names, headed by a seeded
 * shell token: the words after the verb ("run node --test", "запусти node
 * --test", "运行 node --test"), or, in a verb-final clause, the words from the
 * shell token up to the verb ("node --test चलाओ"). A run verb is a seeded
 * `run_verbs` word in any script, or a word ending in a seeded
 * `cjk_run_verbs` verb ("然后运行").
 */
function statedCommand(request) {
  const vocabulary = terminalCommandVocabulary();
  const heads = [...vocabulary.shell_tokens, ...vocabulary.bare_shell_tokens];
  const stops = [...wordsForRole('statement_function_word'), ...wordsForRole('skill_procedure_clause_separator')];
  const words = request.split(/\s+/u).filter(Boolean);
  const runs = (word) => vocabulary.run_verbs.includes(normalizeCommandWord(word)) || vocabulary.run_verbs.includes(bare(word))
    || vocabulary.cjk_run_verbs.some((verb) => bare(word).endsWith(verb));
  let verb = -1;
  words.forEach((word, index) => {
    if (runs(word)) verb = index;
  });
  if (verb < 0) return null;
  const commandFrom = (span) => {
    const command = [];
    for (const word of span) {
      if (stops.includes(bare(word))) break;
      const ends = COMMAND_ENDS.test(word);
      command.push(word.replace(COMMAND_PEEL, ''));
      if (ends) break;
    }
    return command.length && heads.includes(command[0]) ? command.join(' ') : null;
  };
  const after = commandFrom(words.slice(verb + 1));
  if (after !== null) return after;
  const tail = words.slice(verb + 1);
  for (let index = 0; index < tail.length; index += 1) {
    if (heads.includes(tail[index])) return commandFrom(tail.slice(index));
    if (/[.!?\uff01\uff1f\u3002\u0964]$/u.test(tail[index])) break;
  }
  const head = words.slice(0, verb).findLastIndex((word) => heads.includes(word));
  return head < 0 ? null : commandFrom(words.slice(head, verb));
}

/** Mirrors `fn paths_in`: the paths `text` names, each once, in order. */
export function pathsIn(text) {
  return [...new Set(tokens(text).map((token) => cleanPathToken(token.text))
    .filter((path) => looksLikeFilePath(path) && safeRelativePath(path)))];
}

/**
 * A finite declaration frame consumes its source operands before literal
 * routing. The module is named last ("Add a function f(a, b) that returns
 * a - b to m.mjs.") or first, after a declared file noun ("Create a
 * JavaScript file m.mjs that exports a function f(a, b) returning a + b.",
 * G133). Every other word is a seeded function word, the request verb, the
 * code object, the export relation or the module's own language name.
 */
export function closedArithmeticDeclaration(request) {
  if (/[^\x00-\x7f]/u.test(request) || quoteFault(request) !== null) return false;
  const declaration = moduleFunctionRequest(request);
  if (declaration === null || declaration.test !== null || declaration.command !== null
    || declaration.parameters.length !== 2
    || declaration.parameters[0] === declaration.parameters[1]) return false;
  const pathTokens = unquotedPathTokens(request).filter(token => looksLikeFilePath(cleanPathToken(token.text)));
  if (pathTokens.length !== 1 || cleanPathToken(pathTokens[0].text) !== declaration.module) return false;
  const pathStart = request.indexOf(declaration.module, pathTokens[0].start);
  if (pathStart < 0) return false;
  const pathEnd = pathStart + declaration.module.length;
  const opening = request.indexOf('(', declaration.at);
  const closing = request.indexOf(')', opening);
  if (opening < 0 || closing < 0) return false;
  const surfaceWords = roles => new Set(roles.flatMap(role => bareSurfaces(role)
    .flatMap(surface => normalizePrompt(surface).split(/\s+/u))));
  const coveredWords = (text, roles) => {
    const allowed = surfaceWords(roles);
    return tokens(text).every(token => allowed.has(normalizePrompt(token.text)));
  };
  // The end of the leading request verb, or null.
  const actionEnd = (text) => {
    const textTokens = tokens(text);
    const start = firstActionCueStart(textTokens), end = firstActionCueEnd(textTokens);
    if (start !== 0 || end === null) return null;
    const action = normalizePrompt(text.slice(start, end));
    return ['coding_request_verb', 'coding_member_add_action'].some(role =>
      bareSurfaces(role).some(surface => normalizePrompt(surface) === action)) ? end : null;
  };
  // The returned `left op right` over both parameters, and the words after it.
  const returned = (text) => {
    const returnedToken = tokens(text).find(token => bareSurfaces('coding_return_action')
      .some(surface => normalizePrompt(surface) === normalizePrompt(token.text)));
    if (returnedToken === undefined || !coveredWords(text.slice(0, returnedToken.start), ['request_function_word'])) return null;
    const expression = text.slice(returnedToken.end)
      .match(/^\s*([A-Za-z_$][\w$]*)\s*([+*/%-])\s*([A-Za-z_$][\w$]*)(?:\s+(.+?))?\s*$/u);
    if (expression === null || !declaration.parameters.includes(expression[1])
      || !declaration.parameters.includes(expression[3])) return null;
    return expression[4] ?? '';
  };
  if (closing < pathStart) {
    if (!/^[\s.!?;]*$/u.test(request.slice(pathEnd))) return false;
    const prefix = request.slice(0, declaration.at);
    const end = actionEnd(prefix);
    if (end === null || !mentionsRole('coding_request_object', prefix)
      || !coveredWords(prefix.slice(end), ['request_function_word', 'coding_request_object'])) return false;
    const destination = returned(request.slice(closing + 1, pathStart));
    return destination !== null && ['file_edit_target_cue', 'file_write_destination_cue']
      .flatMap(role => bareSurfaces(role)).some(surface => normalizePrompt(surface) === normalizePrompt(destination));
  }
  if (pathEnd > declaration.at) return false;
  const head = request.slice(0, pathStart), link = request.slice(pathEnd, declaration.at);
  const end = actionEnd(head);
  const headTokens = tokens(head.slice(end ?? 0));
  const language = programLanguageBySlug(declaration.language)?.name ?? '';
  const headWords = surfaceWords(['request_function_word']);
  for (const word of normalizePrompt(language).split(/\s+/u).filter(Boolean)) headWords.add(word);
  if (end === null || headTokens.length === 0
    || !surfaceWords(['file_declared_noun']).has(normalizePrompt(headTokens.at(-1).text))
    || !headTokens.slice(0, -1).every(token => headWords.has(normalizePrompt(token.text)))
    || !mentionsRole('coding_request_object', link)
    || !coveredWords(link, ['request_function_word', 'module_export_question', 'coding_request_object'])) return false;
  return returned(request.slice(closing + 1).replace(/[\s.!?;]+$/u, '')) === '';
}

/**
 * The module-function request `task` states, or null: a seeded code construct
 * (`coding_request_object`) the request asks to write or add, a signature,
 * the module it goes in (the first path after the signature whose extension
 * names a language with a test contract), and — when the request names a test
 * (`coding_test_artifact_kind`) — the one other path, the test module.
 */
export function moduleFunctionRequest(task, { requireTestContract = true } = {}) {
  const outside = outsideQuotes(task);
  const normalized = normalizePrompt(outside).toLowerCase();
  if (!mentionsRole('coding_request_object', normalized)
    || !(mentionsRole('coding_request_verb', normalized) || mentionsRole('coding_member_add_action', normalized))) return null;
  const stated = signature(outside);
  if (!stated) return null;
  const parts = clauses(outside);
  const at = parts.findIndex((part) => signature(part)?.name === stated.name);
  // The module is the path the signature's own clause names, before or after
  // it ("math.mjs में एक फ़ंक्शन f(a, b) जोड़ो"); otherwise the first path
  // after the signature.
  const own = at < 0 ? [] : pathsIn(parts[at]);
  const paths = own.length === 1
    ? [own[0], ...pathsIn(outside).filter((path) => path !== own[0])]
    : pathsIn(outside.slice(stated.at));
  const module = paths[0];
  const language = module === undefined ? null : extensionLanguage(module);
  if (language === null || (requireTestContract && contract(language) === null) || !programLanguageBySlug(language)) return null;
  const others = paths.slice(1);
  const wantsTest = mentionsRole('coding_test_artifact_kind', normalized);
  if (others.length > 1 || (wantsTest && others.length !== 1) || (!wantsTest && others.length)) return null;
  // The specification is the signature's clause, joined by the relative
  // clause right after it when the return is stated there ("…, которая
  // возвращает их сумму").
  const returnsIn = (part) => part.split(/\s+/u).some((word) => mentionsRole('coding_return_action', bare(word)));
  const relative = at >= 0 && !returnsIn(parts[at]) && at + 1 < parts.length && returnsIn(parts[at + 1]);
  const clause = at < 0 ? outside : relative ? `${parts[at]} ${parts[at + 1]}` : parts[at];
  return { ...stated, module, test: others[0] ?? null, language, clause, command: statedCommand(outside) };
}


/** Mirrors `fn instruction_clause`: action cues outside operand text. */
function instructionClause(part) {
  let instruction = part;
  for (const path of pathsIn(part)) instruction = instruction.split(path).join(' ');
  for (let stated = signature(instruction); stated !== null; stated = signature(instruction)) {
    const end = instruction.indexOf(')', stated.at) + 1;
    instruction = instruction.slice(0, stated.at) + ' ' + instruction.slice(end);
  }
  return instruction;
}

/** Closed source-request syntax may combine clauses; operation invariants still require observed reads. */
export function compactSourceRequest(task, seed = readText('data/seed/source-authoring-grammar.lino')) {
  if (typeof task !== 'string' || quoteFault(task) !== null || quotedSegmentSpans(task).length !== 0) return null;
  const root = parseLinoRoot(seed ?? '').children.find(node => node.name === 'source-request-compact');
  if (!root) return null;
  const kinds = ['declaration-goal', 'source-discovery', 'reuse-imports', 'verification', 'protect-inputs'];
  const forms = root.children.filter(node => node.name === 'form');
  if (forms.length !== kinds.length || !kinds.every(kind => forms.filter(form => form.id === kind).length === 1)) return null;
  const clauses = [];
  for (const sentence of sourceRequestSentences(task)) {
    const matches = forms.flatMap(form => {
      let match;
      try { match = new RegExp(findChildValue(form, 'pattern'), 'iu').exec(sentence.text); } catch { return []; }
      return match && match[0] === sentence.text ? [{ kind: form.id, captures: { ...match.groups } }] : [];
    });
    if (matches.length !== 1) return null;
    const start = task.indexOf(sentence.text, sentence.span.start);
    if (start < sentence.span.start || start + sentence.text.length > sentence.span.end) return null;
    clauses.push({ ...matches[0], sentence: sentence.text, start, end: start + sentence.text.length });
  }
  if (!kinds.every(kind => clauses.filter(clause => clause.kind === kind).length === 1)) return null;
  const captures = kind => clauses.find(clause => clause.kind === kind).captures;
  const declaration = captures('declaration-goal'), stated = signature(declaration.signature);
  if (!stated || stated.at !== 0 || !declaration.signature.endsWith(')') || !safeRelativePath(declaration.destination)
    || extensionLanguage(declaration.destination) !== 'javascript') return null;
  const sources = captures('source-discovery').sources.split(findChildValue(root, 'source-joiner'));
  const command = captures('verification').command, acceptance = pathsIn(command);
  if (sources.length < 2 || new Set(sources).size !== sources.length || sources.some(path => !safeRelativePath(path) || !looksLikeFilePath(path))
    || sources.includes(declaration.destination) || acceptance.length !== 1 || command !== 'node --test ' + acceptance[0]
    || sources.includes(acceptance[0]) || declaration.destination === acceptance[0]) return null;
  const aliases = [];
  const aliasText = captures('source-discovery').aliases;
  if (aliasText !== undefined) for (const pair of aliasText.split(',')) {
    const match = /^\s*([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)\s*$/u.exec(pair);
    if (!match) return null;
    aliases.push({ exported: match[1], local: match[2] });
  }
  if (new Set(aliases.map(value => value.exported)).size !== aliases.length || new Set(aliases.map(value => value.local)).size !== aliases.length) return null;
  return { name: stated.name, parameters: stated.parameters, destination: declaration.destination,
    inputs: sources, acceptance, command, aliases, goalClause: declaration.goal, sourceClauses: clauses };
}

/** Mirrors `fn observed_callable_request`: operands cannot supply action cues. */
export function observedCallableRequest(task) {
  const compact = compactSourceRequest(task);
  if (compact !== null) return compact;
  const outside = outsideQuotes(task), parts = clauses(outside), stated = signature(outside);
  if (stated === null) return null;
  const at = parts.findIndex((part) => signature(part)?.name === stated.name);
  if (at < 0) return null;
  const authoring = (part) => {
    const normalized = normalizePrompt(instructionClause(part)).toLowerCase();
    return mentionsRole('coding_request_verb', normalized) || mentionsRole('coding_member_add_action', normalized);
  };
  let declaration = parts[at];
  if (!authoring(declaration)) {
    const previous = parts[at - 1];
    if (previous === undefined || !authoring(previous)
      || !mentionsRole('coding-source-artifact-kind', normalizePrompt(instructionClause(previous)).toLowerCase())) return null;
    declaration = previous;
  }
  const own = pathsIn(declaration);
  if (own.length !== 1 || extensionLanguage(own[0]) === null) return null;
  const command = statedCommand(outside), acceptance = command === null ? [] : pathsIn(command);
  if (acceptance.includes(own[0])) return null;
  const inputs = [...new Set([...boundReadPaths(task, 'file_read_action_cue'), ...pathsIn(outside)])]
    .filter((path) => safeRelativePath(path) && path !== own[0] && !acceptance.includes(path));
  if (inputs.length === 0 || !mentionsRole('file_read_action_cue', normalizePrompt(instructionClause(outside)).toLowerCase())) return null;
  return { name: stated.name, parameters: stated.parameters, destination: own[0], inputs, acceptance, command };
}

/**
 * The binary operations the seed relates to a named arithmetic relation: each
 * `coding_fragment` of data/seed/coding-composition-fragments.lino whose idiom
 * is `{left} <operator> {right}`, with the reductions it `supports`
 * (`integer_add` supports `reduce_sum`, `integer_multiply` `reduce_product`).
 */
function relationOperations() {
  return cached('module_function:relations', () => {
    const root = parseLinoRoot(readText('data/seed/coding-composition-fragments.lino') ?? '').children[0];
    return (root?.children || []).map((node) => ({
      idiom: findChildValue(node, 'idiom'),
      supports: (node.children || []).filter((child) => child.name === 'supports').map((child) => String(child.id ?? child.value ?? '')),
      // The realization per language (the Python idiom is the canonical
      // surface) and whether the typed signature takes integers.
      realizations: Object.fromEntries((node.children || []).filter((child) => child.name === 'realization')
        .flatMap((child) => child.children || []).map((child) => [child.name, String(child.value ?? '')])),
      integer: findChildValue(node, 'fragment_signature').replace(/[()]/gu, '').split(/\s+/u)
        .every((type) => type === 'integer'),
    })).filter(({ idiom }) => /^\{left\} \S+ \{right\}$/u.test(idiom));
  });
}

/**
 * `left <operator> right` for the one arithmetic relation `text` names in any
 * seeded language ("their sum", "их сумму", "उनका योग", "它们的乘积"), or
 * null when it names none or several.
 */
function relationExpression(text, samples) {
  if (samples.length !== 2) return null;
  const normalized = normalizePrompt(text).toLowerCase();
  const named = relationOperations()
    .filter(({ supports }) => supports.some((relation) => meaningEvidencedIn(relation, normalized)));
  return named.length === 1 ? fill(named[0].idiom, [['left', samples[0]], ['right', samples[1]]]) : null;
}

/** The calculator's value of `expression`, or null. */
function evaluated(expression) {
  try {
    const value = realm().evaluateArithmetic(expression);
    return value === null || value === undefined ? null : String(value);
  } catch {
    return null;
  }
}

/**
 * The specification's value at `samples`, computed by the calculator, or
 * null: the clause after the seeded return action with the parameters bound
 * to the samples ("a times b" -> "2 times 3"), or, when that names no
 * operands, the arithmetic relation the clause names around its return
 * action applied to the samples in parameter order ("returns their sum" ->
 * "2 + 3"; the relation can precede the verb, as in "उनका योग लौटाता है").
 */
function specifiedValue(request, samples) {
  const words = request.clause.split(/\s+/u);
  const returns = words.findIndex((word) => mentionsRole('coding_return_action', bare(word)));
  if (returns < 0) return null;
  const afterSignature = request.clause.slice(request.clause.indexOf(')') + 1);
  return statedValue(words.slice(returns + 1), afterSignature, request.parameters, samples);
}

/**
 * Mirrors `fn stated_value` in rust/src/agentic_coding/module_function/expression_values.rs: the
 * value a stated return computes at `samples` -- the longest expression the
 * words open with, its parameters bound to the samples ("a - b to m.mjs" ->
 * "2 - 3"; the words after it belong to the request, PR #1188 T92), or else
 * the arithmetic relation `relationText` names applied to the samples.
 */
function completeSymbolicExpression(expression) {
  const lexical = expression.match(/[0-9]+(?:\.[0-9]+)?|[()+*/%−^-]/gu) ?? [];
  if (lexical.join('') !== expression.replace(/\s/gu, '')) return false;
  let operand = true;
  let depth = 0;
  for (const token of lexical) {
    if (operand) {
      if (token === '(') depth += 1;
      else if (token !== '+' && token !== '-' && token !== '−') {
        if (!/^[0-9]/u.test(token)) return false;
        operand = false;
      }
    } else if (token === ')') {
      if (depth === 0) return false;
      depth -= 1;
    } else {
      if (!/^[+*/%−^-]$/u.test(token)) return false;
      operand = true;
    }
  }
  return !operand && depth === 0;
}

export function statedValue(words, relationText, parameters, samples) {
  const bound = words.map((word) => {
    // Bind complete arithmetic lexical tokens; target paths and prose stay intact.
    if (/^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+(?:\.[0-9]+)?|[()+*/%−-])+$/u.test(word)) {
      return word.replace(/[A-Za-z_][A-Za-z0-9_]*/gu, (identifier) => {
        const index = parameters.indexOf(identifier);
        return index < 0 ? identifier : (samples[index] ?? identifier);
      });
    }
    const index = parameters.indexOf(bare(word));
    return index < 0 ? word : (samples[index] ?? word);
  });
  for (let end = bound.length; end > 0; end -= 1) {
    const prefix = bound.slice(0, end).join(' ');
    const symbolic = /[+*/%−-]/u.test(prefix);
    const extracted = symbolic
      ? (completeSymbolicExpression(prefix) ? { expression: prefix } : null)
      : realm().extractArithmeticExpression(prefix);
    if (extracted && extracted.expression) {
      const value = evaluated(extracted.expression);
      if (value !== null) {
        const suffix = words.slice(end);
        if (suffix.length === 0) return value;
        const path = cleanPathToken(suffix.at(-1));
        const cue = suffix.slice(0, -1).join(' ').trim().replace(/\s+/gu, ' ').toLowerCase();
        const ownedTarget = safeRelativePath(path) && looksLikeFilePath(path)
          && ['file_edit_target_cue', 'file_write_destination_cue'].flatMap(role => bareSurfaces(role))
            .some(surface => surface.trim().replace(/\s+/gu, ' ').toLowerCase() === cue);
        if (ownedTarget) return value;
        return null;
      }
    }
  }
  const relation = relationExpression(relationText, samples);
  return relation === null ? null : evaluated(relation);
}

/** The seeded function a language lowers a body into (`{language}_ir_function`), or null. */
function functionTemplate(language) {
  const root = cached('module_function:runtime-templates',
    () => parseLinoRoot(readText('data/seed/coding-discovery-runtime.lino') ?? ''));
  const template = (root.children || []).flatMap((node) => node.children || [])
    .find((node) => node.name === 'template' && String(node.id ?? node.value ?? '') === `${language}_ir_function`);
  return template ? findChildValue(template, 'text') || null : null;
}

/**
 * Mirrors `fn synthesized_source` in rust/src/agentic_coding/module_function.rs:
 * the one seeded integer operation whose idiom meets the specification at
 * every sample pair of the contract, applied to the parameters in order and
 * lowered through the language's function template; null when none or
 * several meet it.
 */
function searchedSource(request, terms) {
  const arity = request.parameters.length;
  const samples = findChildValue(terms, 'samples').split(/\s+/u).filter(Boolean);
  if (arity !== 2 || samples.length < arity) return null;
  const pairs = [];
  for (let index = 0; index + arity <= samples.length; index += arity) pairs.push(samples.slice(index, index + arity));
  const specified = pairs.map((pair) => specifiedValue(request, pair));
  if (specified.some((value) => value === null)) return null;
  const meeting = relationOperations().filter((operation) => operation.integer && pairs.every((pair, index) =>
    evaluated(fill(operation.idiom, [['left', pair[0]], ['right', pair[1]]])) === specified[index]));
  if (meeting.length !== 1) return null;
  const [operation] = meeting;
  const surface = request.language === 'python' ? operation.idiom : operation.realizations[request.language];
  const template = functionTemplate(request.language);
  if (!surface || template === null) return null;
  const expression = fill(surface, [['left', request.parameters[0]], ['right', request.parameters[1]]]);
  return fill(template, [['name', request.name], ['parameters', request.parameters.join(', ')], ['expression', expression]]);
}

/** `source` with `name` imported from `specifier` through the contract's import line. */
function withImport(source, template, name, specifier) {
  const [prefix, suffix] = fill(template, [['specifier', specifier]]).split('{names}');
  const lines = source.split('\n');
  const at = lines.findIndex((line) => line.startsWith(prefix) && line.endsWith(suffix));
  if (at >= 0) {
    const names = lines[at].slice(prefix.length, lines[at].length - suffix.length).split(',').map((part) => part.trim());
    if (!names.includes(name)) lines[at] = `${prefix}${[...names, name].join(', ')}${suffix}`;
    return lines.join('\n');
  }
  const head = prefix.split(/\s/u)[0];
  const last = lines.reduce((found, line, index) => (line.startsWith(head) ? index : found), -1);
  lines.splice(last + 1, 0, `${prefix}${name}${suffix}`);
  return lines.join('\n');
}

/** The import specifier of `module` from a file at `from`, both workspace-relative. */
function specifierFrom(from, module) {
  const base = from.split('/').slice(0, -1);
  const target = module.split('/');
  let shared = 0;
  while (shared < base.length && shared < target.length - 1 && base[shared] === target[shared]) shared += 1;
  const up = base.slice(shared).map(() => '..');
  const path = [...up, ...target.slice(shared)].join('/');
  return up.length ? path : `./${path}`;
}

const withFinalNewline = (text) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

/** The recipe that adds the function and its test and runs the check, or null. */
async function moduleFunctionRecipe(request, moduleSource, testSource, task, toolNames) {
  const terms = contract(request.language);
  const catalog = programLanguageBySlug(request.language);
  // The module is where the function goes and the member-add verb how it
  // gets there, not what it computes: the clause is solved without them, so a
  // path never reads as a page to open and "जोड़ो" (add it) never as a sum.
  const adds = wordsForRole('coding_member_add_action');
  const specification = request.clause.split(request.module).join(' ').split(/\s+/u)
    .filter((word) => word !== '' && !adds.includes(bare(word))).join(' ');
  const answer = await solve(`${specification} ${catalog.name}`, []);
  const program = answer?.synthesized_program;
  // A body stated as an expression ("returns a - b") names no structure the
  // composer can discover; the seeded operation that meets the specification
  // at every sample pair is the function then, as natively (PR #1188 T92).
  const composed = program && program.language === request.language ? program.source : searchedSource(request, terms);
  if (composed === null) return null;
  const definition = fill(findChildValue(terms, 'definition'), [['name', request.name]]);
  const defined = moduleSource.split('\n').some((line) => line.startsWith(definition));
  const source = defined ? moduleSource
    : `${withFinalNewline(moduleSource)}${moduleSource.trim() === '' ? '' : '\n'}${composed}`;
  let inferred = null;
  if (catalog.execution.check_command !== null && catalog.execution.check_command !== undefined) {
    inferred = catalog.execution.check_command.split(catalog.save_as).join(request.module);
  }
  const commands = inferred === null ? [] : [inferred];
  const supporting = [];
  if (request.test !== null) {
    const samples = findChildValue(terms, 'samples').split(/\s+/u).slice(0, request.parameters.length);
    const expected = specifiedValue(request, samples);
    if (expected === null || samples.length !== request.parameters.length) return null;
    const specifier = specifierFrom(request.test, request.module);
    const base = testSource.trim() === '' ? findChildValue(terms, 'header') : withFinalNewline(testSource);
    const imported = withImport(base, findChildValue(terms, 'import'), request.name, specifier);
    const testCase = fill(findChildValue(terms, 'case'),
      [['name', request.name], ['arguments', samples.join(', ')], ['expected', expected]]);
    supporting.push({ path: request.test, source: imported.includes(testCase) ? imported : `${imported}${testCase}` });
  }
  const run = request.command ?? (request.test === null ? null : fill(findChildValue(terms, 'run'), [['test', request.test]]));
  if (run !== null) commands.push(run);
  const recipe = { language: request.language, source, path: request.module, supporting_files: supporting, commands };
  if (inferred !== null) optionalRecipeCommands.set(recipe, inferred);
  return recipe;
}

/** The file `path` as the transcript's read returned it; '' for a missing file, null when unread. */
export function readSource(currentTurn, path) {
  const read = resultForPath(currentTurn, Capability.Read, path, null);
  if (read === null) return null;
  const missing = sourceFromAgentReadResult(read) === null && failureMessage(read, false, true) !== null;
  return missing ? '' : sourceFromReadResult(read);
}

/**
 * Plan the next step of a module-function request: read the module and the
 * test module, then hand the computed recipe to the execution-recipe reroute.
 */
const snapshotObjectIdentities = new WeakMap();
let snapshotObjectSequence = 0;
function optionalSnapshot(value, ancestors = new Set()) {
  if (value === null || typeof value !== 'object') {
    if (['undefined', 'string', 'boolean', 'number'].includes(typeof value) || value === null) return [typeof value, value];
    throw new Error();
  }
  if (ancestors.has(value)) throw new Error();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) throw new Error();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || key === 'toJSON' || !Object.hasOwn(descriptors[key], 'value'))) throw new Error();
  const keys = Object.keys(descriptors);
  if (!Array.isArray(value) && keys.length === 0) {
    if (!snapshotObjectIdentities.has(value)) snapshotObjectIdentities.set(value, ++snapshotObjectSequence);
    return ['opaque', snapshotObjectIdentities.get(value)];
  }
  const nested = new Set(ancestors); nested.add(value);
  return [Array.isArray(value) ? 'array' : 'object', keys.map(key => [key, optionalSnapshot(descriptors[key].value, nested)])];
}
function optionalSnapshotText(value) {
  try { return JSON.stringify(optionalSnapshot(value)); } catch { return null; }
}

const optionalRecipeCommands = new WeakMap();
const optionalCommandPlans = new WeakMap();
/** Mirrors `fn source_owned_optional_command` in rust/src/agentic_coding/module_function/optional_command_port.rs. Read-only source-owner provenance, never policy authority. */
export function sourceOwnedOptionalCommand(plan, task, toolNames, messages, canonicalMessages = messages) {
  const owned = optionalCommandPlans.get(plan);
  if (!owned || owned.messageSnapshot === null || owned.planSnapshot === null || owned.task !== task || owned.tools !== toolNames || owned.messages !== messages
      || owned.messageSnapshot !== optionalSnapshotText(messages)
      || owned.messageSnapshot !== optionalSnapshotText(canonicalMessages)
      || owned.planSnapshot !== optionalSnapshotText(plan)) return null;
  return Object.freeze({
    command: owned.command,
    withoutInferredCheck() {
      if (owned.messageSnapshot !== optionalSnapshotText(messages)
          || owned.messageSnapshot !== optionalSnapshotText(canonicalMessages)
          || owned.planSnapshot !== optionalSnapshotText(plan)) return null;
      return planSymbolicCommandReroute(canonicalMessages, toolNames,
        { execution_recipe: { ...owned.recipe, commands: owned.recipe.commands.slice(1) } });
    },
  });
}

export async function planModuleFunctionStep(task, messages, toolNames) {
  const observed = observedCallableRequest(task);
  if (observed !== null) return planObservedCallableStep(observed, messages, toolNames);
  const request = moduleFunctionRequest(task);
  if (!request) return null;
  if (request.test === null && !closedArithmeticDeclaration(task)) return resolvedFinalAnswer(
    renderSeededOutcome('coding-source-authoring-contract-missing', task, '') ?? '',
    FinalDisposition.Gap, 'module-function-request-unconsumed');
  const currentTurn = messages.slice(evidenceWindowStart(messages));
  const readTool = toolFor(toolNames, Capability.Read);
  const sources = [];
  for (const path of [request.module, request.test].filter((path) => path !== null)) {
    const source = readSource(currentTurn, path);
    if (source === null) return readTool ? planOne(readTool, readArguments(path)) : null;
    sources.push(source);
  }
  const recipe = await moduleFunctionRecipe(request, sources[0], sources[1] ?? '', task, toolNames);
  if (!recipe) return resolvedFinalAnswer(renderSeededOutcome('coding-source-authoring-contract-missing', task, '') ?? '',
    FinalDisposition.Gap, 'module-function-recipe-missing');
  const plan = planSymbolicCommandReroute(messages, toolNames, { execution_recipe: recipe });
  const inferred = optionalRecipeCommands.get(recipe);
  const writeTool = toolFor(toolNames, Capability.Write);
  const progress = writeTool ? recipeProgressAfterLatestUser(messages, writeTool, recipe, recipe.commands) : null;
  if (inferred !== undefined && progress?.files_written === 1 + recipe.supporting_files.length
      && progress.commands_done === 0 && plan?.kind === 'tool_calls' && plan.calls.length === 1
      && plan.calls[0].tool === toolFor(toolNames, Capability.Run)
      && plan.calls[0].arguments === JSON.stringify({ command: inferred })) {
    optionalCommandPlans.set(plan, { task, tools: toolNames, messages, recipe, command: inferred,
      messageSnapshot: optionalSnapshotText(messages), planSnapshot: optionalSnapshotText(plan) });
  }
  return plan;
}
