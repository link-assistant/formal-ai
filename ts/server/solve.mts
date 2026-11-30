// The symbolic answer the protocol adapters project: the worker's `solve`
// result recast as the Rust `SymbolicAnswer` (rust/src/engine_answer.rs), plus
// the deterministic helpers every adapter shares (`stable_id`,
// `estimate_tokens`) and the tool-policy refusals of
// rust/src/protocol_policy.rs.

import { issueFormForPrompt } from '../agentic/report_issue.mjs';
import { hasCapabilityRefusal } from './answer-metadata.mjs';
import { finalizeServerAnswer } from './derivation-store.mjs';
import { beginTurn, endTurn, gateTurn } from './debug-session.mjs';
import { ensureNodeHost } from './node-host-install.mjs';
import { eventLogEvidenceLinks } from './evidence-links.mjs';
import { f32 } from './json.mjs';
import { estimateTokens, stableId } from './ids.mjs';
import { serverMessage } from './messages.mjs';
import { noteLearned } from './meta-learned.mjs';
import { nativeProgramAnswer } from './program-report.mjs';
import { answerFromMemoryIfRequested } from './memory-answer.mjs';
import { nativeSolverLog } from './solver-log.mjs';
import { thinkingStepsFromEvents } from './solver-trace.mjs';
import { answerLinksFromLog, solverLogFromWorker } from './answer-links.mjs';
import { applyRetainedAmendments, solveWithStandingRequirements } from './standing-requirements.mjs';
import { thinkingStep, thinkingStepsFromWorker } from './thinking.mjs';
import { currentRequestScope, eventsInScope } from './standing-scope.mjs';

export { estimateTokens, stableId };

export async function statelessIssueForm(ctx, prompt) {
  await ensureNodeHost(ctx);
  return issueFormForPrompt(prompt);
}

/**
 * @typedef {{
 *   intent: string, answer: string, confidence: number,
 *   evidence_links: Array<string>, thinking_steps: Array<object>,
 *   links_notation: string
 * }} SymbolicAnswer
 */

const PRIOR_TURN_USER = 'prior_turn:user';
const PRIOR_TURN_ASSISTANT = 'prior_turn:assistant';
const ASSISTANT_ROLE = 'assistant';
const RESPONSE_KIND = 'response';
const META_RESPONSE_LINK = 'response:meta_reasoner';
const BROWSER_TRACE_PREFIX = 'trace:';
const NATIVE_PROMPT_LINK = /^prompt:prompt_[0-9a-f]{16}$/u;

/**
 * The worker's own evidence without what `finalize` appends after it: the
 * browser trace (`trace:<event>` per dispatch event) and the native links of
 * its log, which open with the prompt link. What is left is the handler's.
 */
function handlerEvidence(evidence) {
  const native = evidence.findIndex((link) => NATIVE_PROMPT_LINK.test(link));
  let end = native < 0 ? evidence.length : native;
  while (end > 0 && evidence[end - 1].startsWith(BROWSER_TRACE_PREFIX)) end -= 1;
  return evidence.slice(0, end);
}

/**
 * Mirrors rust/src/event_log.rs `build_evidence_links` over the native log
 * the worker recorded (`solverEvents`), after the `prior_turn:*` events
 * `solve_with_history` opens the log with; a meta-reasoner answer extends the
 * links with its own evidence (rust/src/meta_reasoner/integration.rs
 * `project`). Null when the worker recorded no native log.
 */
export function solverEvidenceLinks(result, history = []) {
  const events = Array.isArray(result?.solverEvents) ? result.solverEvents : null;
  if (!events) return null;
  const priorTurns = (history || []).map((turn) => ({
    kind: turn?.role === ASSISTANT_ROLE ? PRIOR_TURN_ASSISTANT : PRIOR_TURN_USER,
    payload: String(turn?.content ?? ''),
  }));
  const links = eventLogEvidenceLinks([...priorTurns, ...events], result?.intent);
  if (!links) return null;
  const response = events.findLast((event) => event.kind === RESPONSE_KIND);
  if (response?.payload === META_RESPONSE_LINK && Array.isArray(result?.evidence)) {
    links.push(...handlerEvidence(result.evidence.map(String)));
  }
  return links;
}

const SEARCH_REQUEST_EVIDENCE = 'web_search:request:';

/** The query a worker web search ran, from its handler evidence. */
function searchedQuery(result) {
  if (result?.intent !== 'web_search' || !Array.isArray(result.evidence)) return undefined;
  const link = result.evidence.find(entry => String(entry).startsWith(SEARCH_REQUEST_EVIDENCE));
  return link === undefined ? undefined : String(link).slice(SEARCH_REQUEST_EVIDENCE.length);
}

/**
 * Recast a worker answer as a `SymbolicAnswer`.
 * @param {object} result the worker's `solve` value
 * @param {Array<{role: string, content: string}>} [history] the turns it was solved after
 * @returns {SymbolicAnswer}
 */
export function symbolicFromWorker(result, history = [], { readOnly = false } = {}) {
  const answer = nativeProgramAnswer(String(result?.content ?? ''), result?.programExecution);
  if (!readOnly) noteLearned(result?.memoryOperation);
  const log = solverLogFromWorker(result, history);
  return {
    ...(result?.outputProjection ? {output_projection:result.outputProjection} : {}),
    intent: String(result?.intent ?? 'unknown'),
    ...(hasCapabilityRefusal(result?.evidence, result?.solverEvents) ? { capability_refusal: true } : {}),
    answer,
    confidence: Number(result?.confidence ?? 0),
    evidence_links: solverEvidenceLinks(result, history)
      ?? (Array.isArray(result?.evidence) ? result.evidence.map(String) : []),
    // The native solver's event log when the worker recorded one (it always
    // does on the finalize path); the browser trace otherwise.
    thinking_steps: Array.isArray(result?.solverEvents)
      ? thinkingStepsFromEvents(result.solverEvents, answer)
      : thinkingStepsFromWorker(result?.steps || []),
    links_notation: answerLinksFromLog(log, String(result?.intent ?? 'unknown'), answer),
    // Off the wire: the raw traces `learning_trace_from_symbolic_answer`
    // (js/server/self-improvement.mjs) rebuilds the solver log from.
    worker_steps: Array.isArray(result?.steps) ? result.steps : [],
    solver_events: log?.events,
    // Off the wire: a function the browser synthesized, which the agentic
    // reroute turns into an execution recipe (`attachExecutionRecipe`).
    synthesized_program: result?.synthesizedProgram ?? undefined,
    // Off the wire: the query a web search ran (issue #1654), which a hosted
    // `web_search` tool reports as its `web_search_call` item.
    search_query: searchedQuery(result),
  };
}

/**
 * Solve `prompt` after `history` with the booted worker.
 * @param {{worker: import('./worker-host.mjs').WorkerHost}} ctx
 * @param {string} prompt
 * @param {Array<{role: string, content: string}>} history
 * @returns {Promise<SymbolicAnswer>}
 */
export async function solveSymbolic(ctx, prompt, history, options = {}) {
  // Issue #667 (R383): under a debug session the solve waits at its first
  // stage (`impulse`) before the worker runs; `gateTurn` continues the turn.
  await beginTurn(ctx, prompt);
  try {
    return await solveBegun(ctx, prompt, history, options);
  } finally {
    endTurn(ctx);
  }
}

/**
 * Issue #1654: which search sources a web search asked and what each returned
 * (a count, or why it failed), kept in the session log. The answer names the
 * sources it used; how the others failed belongs to the log, not the answer.
 */
function logSearchProviders(ctx, diagnostics) {
  for (const provider of diagnostics?.providers ?? []) {
    ctx.logger?.log(provider.ok ? 'debug' : 'warn', 'web_search:provider', {
      component: 'web_search',
      detail: {
        id: provider.id, ok: provider.ok, count: provider.count ?? 0,
        elapsed_ms: provider.elapsedMs, final_url: provider.finalUrl, error: provider.error,
      },
    });
  }
}

async function solveBegun(ctx, prompt, history, options) {
  const result = await ctx.worker.solve(prompt, history, {
    ...ctx.outputConfiguration, ...options, readOnly: ctx.ephemeral === true,
  });
  // R1013: the formalization, intent-formalization and meta-core records the
  // native solver logs between the worker's prelude and its handler events.
  if (Array.isArray(result?.solverEvents)) {
    await ensureNodeHost(ctx);
    result.solverEvents = nativeSolverLog(result);
    if (!ctx.ephemeral) {
      for (const { kind, payload } of result.solverEvents) {
        if (kind.startsWith('how_to:') || kind === 'conflict:source_disagreement') {
          ctx.logger?.log('debug', kind, { component: 'procedure.retrieval', detail: payload });
        }
      }
    }
  }
  logSearchProviders(ctx, result?.diagnostics);
  // The native solver answers a summarize request (not a returning-user recap)
  // with the `Conversation summary: … User turns:` envelope; the browser
  // worker's report is statistics only. A client that compacts its session
  // keeps that answer as the summary, so the server answers like native
  // (PR #1188 dogfooding: the Agent CLI lost the task after a compaction).
  if (result?.intent === 'summarize_conversation' && !(result.evidence || []).includes('summarization:format:plain')) {
    await ensureNodeHost(ctx);
    const { conversationSummaryEnvelope } = await import('../agentic/crate/conversation_summary.mjs');
    const envelope = conversationSummaryEnvelope(prompt, history);
    if (envelope !== null) result.content = envelope;
  }
  // Issue #1184 R1184-9: every native solve ends in `finalize_answer`, which
  // links, appends and persists the answer's derivation record.
  const symbolic = symbolicFromWorker(result, history, { readOnly: ctx.ephemeral });
  // Issue #667 (R383): a held turn is neither persisted nor answered until it is released.
  if (ctx.debugSession) await ensureNodeHost(ctx);
  await gateTurn(ctx, symbolic.thinking_steps);
  const answer = await finalizeServerAnswer(ctx, symbolic, result);
  return answer;
}

/** The store's `MemoryEvent`s the protocol surfaces answer with (`store.events()`). */
function memoryEvents(ctx) {
  const events = ctx.memory && typeof ctx.memory.events === 'function' ? ctx.memory.events() : [];
  // Issue #1559: a request sees only memory recorded in its own scope.
  return eventsInScope(events, currentRequestScope());
}

/**
 * The memory answer the chat-completions and responses surfaces give ahead
 * of the solver: rust/src/protocol.rs runs `answer_from_memory_if_requested`
 * over `memoryPrompt`, then `apply_retained_amendments` over `amendPrompt`.
 * @param {{worker: import('./worker-host.mjs').WorkerHost, memory?: object}} ctx
 * @param {string} memoryPrompt
 * @param {Array<{role: string, content: string}>} history
 * @param {string} [amendPrompt]
 * @returns {Promise<SymbolicAnswer|null>}
 */
export async function answerFromMemory(ctx, memoryPrompt, history, amendPrompt = memoryPrompt) {
  const events = memoryEvents(ctx);
  const seed = await ctx.worker.seedReaders();
  const answer = answerFromMemoryIfRequested(seed, memoryPrompt, history, events);
  return answer ? applyRetainedAmendments(amendPrompt, answer, events) : null;
}

/**
 * Mirrors rust/src/dreaming_application.rs `solve_with_standing_requirements`:
 * the solver answer with every matching retained requirement restated as a
 * user turn, else the pre-learned cache when the solver found no route.
 * @param {{worker: import('./worker-host.mjs').WorkerHost, memory?: object}} ctx
 * @param {string} prompt
 * @param {Array<{role: string, content: string}>} history
 * @returns {Promise<SymbolicAnswer>}
 */
export async function solveWithMemory(ctx, prompt, history, options = {}) {
  const events = memoryEvents(ctx);
  const seed = await ctx.worker.seedReaders();
  return solveWithStandingRequirements(
    (text, turns) => solveSymbolic(ctx, text, turns, options),
    seed.normalizePrompt,
    prompt,
    history,
    events,
  );
}

function policyThinkingSteps(detail) {
  return [thinkingStep(0, 'policy_refusal', detail, 'high', 'policy')];
}

/** `tool_call_refusal_answer`. @returns {SymbolicAnswer} */
export function toolCallRefusalAnswer() {
  const policy = 'agent_mode_required_for_tools';
  return {
    intent: 'tool_call_refused',
    answer: serverMessage('tool_call_refused'),
    confidence: 1,
    evidence_links: [`policy:${policy}`],
    thinking_steps: policyThinkingSteps(policy),
    links_notation: `tool_call_refusal\n  policy "${policy}"\n  thinking_step "policy_refusal ${policy}"\n`,
  };
}

/** The `confidence` field as Rust prints an `f32`. @param {number} value */
export function confidenceValue(value) {
  return f32(value);
}
