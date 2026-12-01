// Request-local formalization, mirrored by rust/src/protocol/request_context.rs.
// Grammar and answer prose are shared data; no message is persisted here.
import { readRepoFile } from './lino.mjs';
import { plainText, chatPromptAndHistory } from './chat-request.mjs';
import { thinkingStep } from './thinking.mjs';
import { readableUrls } from './readable-url.mjs';
import { flattenHeadings, printsLiteralHeadings } from './markdown-headings.mjs';
import { generateChatTitle } from '../agentic/crate/summarization_dialog.mjs';
import { detect, languageFromSlug, surfaceMatchesLanguage } from '../agentic/crate/language.mjs';

const rules = JSON.parse(readRepoFile('data/meta/request-context.json'));
const re = pattern => new RegExp(pattern, 'iu');
const captures = (name, text) => rules[name].map(pattern => re(pattern).exec(text)).find(Boolean);
const languageOf = value => Object.keys(rules.languages).find(code => rules.languages[code].includes(value));

export function formalizeRequest(messages) {
  const { prompt, history } = chatPromptAndHistory(messages);
  const constraints = [];
  let titleTask = false;
  let titleShape = { key: null, capitalized: false };
  messages.forEach((message, index) => {
    const role = message.role.toLowerCase();
    if (!['system', 'developer'].includes(role)) return;
    const content = plainText(message.content);
    if (role === 'system' && re(rules.titleTask).test(content)) {
      titleTask = true;
      // Claude Code names a session as `{"title": …}` (issue #1668): the shape
      // the title prompt asks for is the title answer's shape, not a constraint.
      titleShape = { key: re(rules.titleJsonField).exec(content)?.[1] ?? null, capitalized: re(rules.titleCapitalized).test(content) };
      return;
    }
    for (const text of content.split(re(rules.clauseSeparator)).map(text => text.trim()).filter(Boolean)) {
      // Style guidance and section introductions do not specify a response schema.
      if (re(rules.responseGuidance).test(text)) continue;
      // A quoted example or conditional continuation is not a direct instruction.
      if (!re(rules.directiveCue).test(text)) continue;
      const add = (kind, value) => constraints.push({ role, index, text, kind, value, status: 'pending' });
      if (re(rules.briefOutput).test(text)) { add('output', rules.briefOutputKind); continue; }
      const lines = captures('lineLimit', text);
      if (lines) {
        add('output', [rules.lineLimitKind, lines[1].toLowerCase(), rules.numberWords[lines[2].toLowerCase()] ?? lines[2], lines[3] ? 'code' : '', lines[4] ? 'detail' : ''].join('|'));
        continue;
      }
      if (re(rules.negated).test(text) && (re(rules.outputCue).test(text) || ['language', 'format', 'labels', 'length'].some(kind => captures(kind, text)))) {
        add('output', text);
        continue;
      }
      let recognized = false;
      const covered = [];
      for (const kind of ['language', 'format', 'labels', 'length']) {
        const match = captures(kind, text);
        if (!match) continue;
        let value = match[1].toLowerCase();
        if (kind === 'language' && (rules.formats.includes(value)
          || (value === 'plain' && captures('format', text)))) continue;
        covered.push([match.index, match.index + match[0].length]);
        if (kind === 'labels') value += `|${match[2].toLowerCase()}`;
        if (kind === 'length') value += `|${rules.numberWords[match[2].toLowerCase()] ?? match[2]}`;
        if (kind === 'format') value = value.replace(/\s+/gu, ' ');
        add(kind, value);
        recognized = true;
      }
      const residue = text.split('').map((char, index) => covered.some(([start, end]) => index >= start && index < end) ? ' ' : char).join('');
      if ((!recognized && re(rules.outputCue).test(text)) || (recognized && !re(rules.ignorableResidue).test(residue))) add('output', text);
    }
  });
  // System outranks developer; the last instruction at the same rank wins.
  for (const item of constraints) {
    const winner = constraints.filter(other => other.kind === item.kind)
      .sort((a, b) => Number(a.role === 'system') - Number(b.role === 'system') || a.index - b.index || constraints.indexOf(a) - constraints.indexOf(b)).at(-1);
    if (winner !== item) item.status = 'superseded';
  }
  const active = kind => constraints.find(item => item.kind === kind && item.status !== 'superseded');
  const format = active('format')?.value;
  const preserveAnswerBody = Boolean(titleTask || active('labels') || active('length') || (format
    && ![rules.plainFormat, rules.plainTextFormat].includes(format)));
  const answerText = format === rules.supportedFormat ? body => JSON.parse(body)[rules.jsonAnswerKey] : body => body;
  return { prompt, history, constraints, active, titleTask, titleShape, preserveAnswerBody, answerText, language: active('language')?.value === rules.sameLanguage ? detect(prompt) : languageOf(active('language')?.value) };
}

function subject(text) {
  return text.toLowerCase().split(/\s+/u).map(word => rules.subjectAliases[word] ?? word)
    .filter(word => !rules.subjectModifiers.includes(word)).join(' ');
}

/** Short-circuit only a request with grounded dialogue data or a binary task. */
export function contextualAnswer(context) {
  if (context.titleTask && context.prompt.trim()) {
    // The session a title names, without the `<session>` wrapper and the
    // naming instructions that follow it (issue #1668).
    const prompt = (re(rules.titleSession).exec(context.prompt)?.[1] ?? context.prompt).trim() || context.prompt.trim();
    const language = detect(prompt);
    const title = generateChatTitle([{ role: 'user', text: prompt }], language) || prompt;
    const line = Array.from(title.trim().split(/\r?\n/u, 1)[0]).slice(0, rules.titleMaxCharacters).join('').trim();
    const { key, capitalized } = context.titleShape;
    const [first = '', ...rest] = Array.from(line);
    const named = capitalized ? first.toUpperCase() + rest.join('') : line;
    return answer(key ? JSON.stringify({ [key]: named }) : named, 'conversation_title');
  }
  const recall = captures('recall', context.prompt);
  if (recall) {
    for (let index = context.history.length - 1; index >= 0; index--) {
      const turn = context.history[index];
      if (turn.role !== 'user') continue;
      for (const sentence of turn.content.trim().split(re(rules.factSeparator)).reverse()) {
        const fact = re(rules.assertion).exec(sentence.trim());
        if (fact && subject(fact[1]) === subject(recall[1])) {
          return answer(fact[2], 'dialogue_fact', [`user[${index}]:${fact[1]}=${fact[2]}`]);
        }
      }
    }
    return answer(rules.missingFact, 'dialogue_fact_missing');
  }
  const labels = context.active('labels');
  if (labels?.value === rules.binaryLabels.join('|')) {
    const match = re(rules.comparison).exec(context.prompt);
    if (match) {
      const comparison = compareDecimals(match[1], match[3]);
      const relation = rules.relations[match[2].toLowerCase()];
      const result = relation === 'gt' ? comparison > 0 : relation === 'lt' ? comparison < 0 : comparison === 0;
      const symbolic = answer(rules.binaryLabels[result ? 0 : 1], 'request_comparison');
      symbolic.thinking_steps.push(thinkingStep(0, 'request_comparison', `${match[1]}:${relation}:${match[3]}:${result}`, 'high', 'request_context'));
      return symbolic;
    }
  }
  return null;
}

// Compare finite decimal strings exactly, without a float precision boundary.
function compareDecimals(left, right) {
  const parts = value => {
    const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
    const integer = whole.replace(/^0+/u, '') || '0';
    const decimal = fraction.replace(/0+$/u, '');
    return { integer, decimal, negative: value.startsWith('-') && (integer !== '0' || decimal !== '') };
  };
  const a = parts(left), b = parts(right);
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  const width = Math.max(a.decimal.length, b.decimal.length);
  const compare = (a, b) => a === b ? 0 : a > b ? 1 : -1;
  const result = compare(a.integer.length, b.integer.length) || compare(a.integer, b.integer)
    || compare(a.decimal.padEnd(width, '0'), b.decimal.padEnd(width, '0'));
  return a.negative ? -result : result;
}

function answer(text, intent, facts = []) {
  return { answer: text, intent, confidence: 1, evidence_links: facts.map(fact => `request_fact:${fact}`),
    thinking_steps: facts.map((fact, index) => thinkingStep(index, 'request_fact', fact, 'high', 'request_context')),
    links_notation: `(request_context (intent ${intent}) (answer ${JSON.stringify(text)}))` };
}

export function composeFinalAnswer(messages, text, steps) {
  return composeRequestAnswer(messages, { ...answer(text, 'agentic_final'), thinking_steps: steps });
}

/** Compose the final symbolic answer, including cached/refused answers. */
export function composeRequestAnswer(messages, symbolic) {
  // Cited links read as `https://ru.wikihow.com/хорошо-покакать`, not as
  // percent-escapes (issue #1668); code and preserved bodies stay verbatim.
  // A worker answer also carries its `output_projection`; a rewritten answer
  // no longer matches it, so `projectServerAnswer` re-formalizes the readable
  // text as Rust's `create_projected_chat_completion` does.
  const context = formalizeRequest(messages);
  if (!context.preserveAnswerBody && typeof symbolic.answer === 'string') symbolic = { ...symbolic, answer: readableUrls(symbolic.answer) };
  // codex prints `## Title` verbatim: fall back to a bold line, or to the bare
  // title when plain text was asked for (issue #1668).
  if (!context.preserveAnswerBody && typeof symbolic.answer === 'string' && printsLiteralHeadings(messages, rules.literalHeadingClients ?? [])) {
    symbolic = { ...symbolic, answer: flattenHeadings(symbolic.answer, context.active('format')?.value !== rules.plainTextFormat) };
  }
  if (!context.constraints.length) return symbolic;
  const projection = symbolic.output_projection;
  let text = context.preserveAnswerBody && projection?.content === symbolic.answer ? projection.text : symbolic.answer;
  const format = context.active('format')?.value;
  // Plain text has no Markdown headings, whatever the handler: the one
  // fence-aware rule codex answers use (issue #1668).
  if (format === rules.plainTextFormat) text = flattenHeadings(text, false);
  const languageText = text;
  if (format === rules.supportedFormat) text = JSON.stringify({ [rules.jsonAnswerKey]: text });
  const unmet = [];
  for (const item of context.constraints) {
    if (item.status === 'superseded') continue;
    let satisfied = false;
    if (item.kind === 'language') {
      // Only the seeded language override can authorize a localized answer.
      // English also rejects a handler that leaked another script's prose.
      satisfied = (item.value === rules.sameLanguage ? Boolean(languageFromSlug(context.language)) : Boolean(languageOf(item.value))) && (context.language !== 'en' || !/[\p{Script=Cyrillic}\p{Script=Han}\p{Script=Devanagari}]/u.test(languageText))
        && (surfaceMatchesLanguage(languageText, context.language) || !/\p{L}/u.test(languageText));
    }
    if (item.kind === 'output') {
      if (item.value === rules.briefOutputKind) {
        const words = (text.match(new RegExp(rules.word, 'gu')) ?? []).length;
        const lines = text === '' ? 0 : text.split(/\r?\n/u).length - Number(text.endsWith('\n'));
        satisfied = words <= rules.briefLimits.words && lines <= rules.briefLimits.lines;
      }
      const [kind, mode, count, code, exception] = item.value.split('|');
      if (kind === rules.lineLimitKind) {
        // The explicit code-generation exemption counts prose outside fenced blocks.
        const measured = code === 'code' ? text.replace(new RegExp(rules.fencedCodeBlock, 'gu'), '') : text;
        const lines = measured === '' ? 0 : measured.split(/\r?\n/u).length - Number(measured.endsWith('\n'));
        const comparison = compareDecimals(String(lines), count);
        // A how-to or lookup answer *is* the detail a client's "unless user asks for detail" clause allows.
        satisfied = exception === 'detail' && (re(rules.detailRequest).test(context.prompt) || rules.detailIntents.includes(symbolic.intent))
          || (mode === 'exactly' ? comparison === 0 : rules.strictLineModes.includes(mode) ? comparison < 0 : comparison <= 0);
      }
    }
    if (item.kind === 'labels') satisfied = item.value.split('|').includes(text.toLowerCase());
    if (item.kind === 'length') {
      const [mode, count] = item.value.split('|');
      const length = (text.match(new RegExp(rules.word, 'gu')) ?? []).length;
      const comparison = compareDecimals(String(length), count);
      satisfied = mode === 'exactly' ? comparison === 0 : comparison <= 0;
    }
    if (item.kind === 'format') satisfied = [rules.supportedFormat, rules.plainFormat, rules.plainTextFormat, rules.markdownFormat].includes(item.value);
    item.status = satisfied ? 'applied' : 'unmet';
    if (!satisfied) unmet.push(item);
  }
  if (unmet.length) {
    const refuse = () => {
      const refusal = unmet.map(item => rules.refusal.replace('{kind}', item.kind).replace('{text}', item.text)).join(' ');
      return context.active('format')?.value === rules.supportedFormat ? JSON.stringify({ [rules.jsonAnswerKey]: refusal }) : refusal;
    };
    const labels = context.active('labels');
    if (labels?.status === 'applied') { labels.status = 'unmet'; unmet.push(labels); }
    const language = context.active('language');
    if (language?.status === 'applied' && context.language !== rules.refusalLanguage) {
      language.status = 'unmet'; unmet.push(language);
    }
    text = refuse();
    const length = context.active('length');
    if (length?.status === 'applied') {
      const [mode, count] = length.value.split('|');
      const words = (text.match(new RegExp(rules.word, 'gu')) ?? []).length;
      const comparison = compareDecimals(String(words), count);
      if (mode === 'exactly' ? comparison !== 0 : comparison > 0) {
        length.status = 'unmet'; unmet.push(length); text = refuse();
      }
    }
  }
  const steps = [...symbolic.thinking_steps];
  for (const item of context.constraints) {
    steps.push(thinkingStep(steps.length, 'request_constraint', `${item.role}[${item.index}]:${item.kind}:${item.status}:${item.text}`, 'high', 'request_context'));
  }
  return { ...symbolic, answer: text, thinking_steps: steps,
    intent: unmet.length ? 'request_constraint_refusal' : symbolic.intent,
    links_notation: `${symbolic.links_notation}\n(request_context (answer ${JSON.stringify(text)}))` };
}
