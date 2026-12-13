// The agentic loop on the JavaScript server: rust/src/protocol.rs
// `agentic_outcome`, `command_reroute_plan`, `groundable_tool_names`,
// `chat_completion_from_plan` and `response_from_plan`, with
// rust/src/protocol_policy.rs `tool_permission_refusal_answer`.
//
// The deterministic planner itself is the port in js/agentic/ (R1015); this
// module installs its host over the booted worker and projects its plans onto
// the Chat Completions and Responses wire shapes exactly as Rust does.

import { invalidArguments } from '../agentic/crate/tool_call_validation.mjs';
import { serverMessage } from './messages.mjs';
import { repeatedActionStop } from '../agentic/repetition_guard.mjs';
import { observedPlanTerminal } from '../logging/terminal-events.mjs';
import { workItemRecordOf } from '../agentic/work_item_report.mjs';
import { currentDialogId } from './dialog-log.mjs';
import { chatPromptAndHistory, plainText, requestsToolExecution } from './chat-request.mjs';
import { Capability } from '../agentic/capability.mjs';
import { estimateTokens, stableId } from './ids.mjs';
import { resolveModelId } from './seed.mjs';
import { appliedAmendmentSteps } from './standing-requirements.mjs';
import { renderThinkingSteps, thinkingStep } from './thinking.mjs';
import { clientWorkingDirectory, latestUserTurn } from '../agentic/content.mjs';
import { turnActionNarration } from '../agentic/narration.mjs';
import { ensureNodeHost } from './node-host-install.mjs';
import { agenticMessage } from '../agentic/messages.mjs';
import { planSymbolicCommandReroute } from '../agentic/command_reroute.mjs';
import { planShellStep } from '../agentic/planner.mjs';
import { toolFor } from '../agentic/capability_router.mjs';
import { FinalDisposition, jsonText, resolvedFinalAnswer } from '../agentic/plan.mjs';
import { planUnverifiedProcedureResearch, researchingProcedure } from '../agentic/web_research.mjs';
import { planTextReportFlow } from '../agentic/report_issue.mjs';
import { suppliedFileAnswer } from '../agentic/file_read/supplied.mjs';
import { planChatStepResolved, toolCapability } from '../agentic/planner.mjs';
import { projectDeclaredCommandKeys } from '../agentic/tool_result.mjs';
import { agenticToolPermissionDenial, findToolDefinition, isHostedToolDefinition, plansOnlyHostedSearch, requestedToolNames, responseToolCallIdentity } from '../agentic/protocol_policy.mjs';
import { customResponseToolInput, isCustomResponseTool, responseArgumentsForTool } from '../agentic/crate/protocol_responses.mjs';
import { projectAppendContracts } from '../agentic/append_contract.mjs';
import { ungroundedIdentityArguments } from '../agentic/crate/tool_scope.mjs';
import { currentRequestScope, eventsInScope } from './standing-scope.mjs';
import { composeFinalAnswer } from './request-context.mjs';
import { answerMetadata } from './answer-metadata.mjs';

/** Install the planner host over `ctx.worker` once (shared with js/server/solve.mjs). */
async function ensureHost(ctx) {
  await ensureNodeHost(ctx);
}
function memoryEvents(ctx) {
  const events = ctx.memory && typeof ctx.memory.events === 'function' ? ctx.memory.events() : [];
  // Issue #1559: a request sees only memory recorded in its own scope.
  return eventsInScope(events, currentRequestScope());
}

/**
 * `dreaming_application::applied_amendment_steps`: the retained amendments a
 * final agentic answer was given under, as trace steps (issue #1559 §5).
 */
function amendmentSteps(ctx, prompt) {
  return appliedAmendmentSteps(prompt, memoryEvents(ctx));
}

/** `tool_permission_refusal_answer`. */
export function toolPermissionRefusalAnswer(denial) {
  const {
    capability
  } = denial;
  const detail = `package_permission_required:${capability}`;
  return {
    intent: 'tool_call_refused',
    answer: agenticMessage('tool_permission_refused', {
      capability,
      reason: denial.reason
    }),
    confidence: 1,
    evidence_links: [`policy:${detail}`],
    thinking_steps: [thinkingStep(0, 'policy_refusal', detail, 'high', 'policy')],
    links_notation: `tool_call_refusal\n  policy "package_permission_required"\n  capability "${capability}"\n  thinking_step "policy_refusal ${detail}"\n`
  };
}

/** `available_client_tool`: a restricted schema needs affirmative client context. */
function availableClientTool(name, definition, messages, tableValue) {
  const suffix = tableValue('client-tool-unavailable-descriptions', name);
  const description = (definition?.function ?? definition)?.description;
  if (!suffix || typeof description !== 'string' || !description.trimEnd().endsWith(suffix)) return true;
  const expected = tableValue('client-tool-availability-context', name);
  const open = tableValue('client-tool-availability-context', 'open-tag');
  const close = tableValue('client-tool-availability-context', 'close-tag');
  if (!expected || !open || !close) return false;
  for (const message of messages.toReversed()) {
    if (message.role.toLowerCase() !== 'developer') continue;
    const text = plainText(message.content);
    const start = text.lastIndexOf(open);
    if (start === -1) continue;
    const end = text.indexOf(close, start + open.length);
    return end !== -1 && text.slice(start + open.length, end).trim().split('\n', 1)[0].trimEnd() === expected;
  }
  return false;
}

/** `groundable_tool_names`: the advertised tools this request can address. */
function groundableToolNames(request, names, tableValue) {
  const context = request.messages.map(message => plainText(message.content)).join('\n');
  return names.filter(name => {
    const definition = findToolDefinition(request.tools, name);
    return !definition || (availableClientTool(name, definition, request.messages, tableValue)
      && ungroundedIdentityArguments(definition, {}, context).length === 0);
  });
}

/**
 * `agentic_outcome`: `{kind: 'refused', answer}`, `{kind: 'planned', plan}`
 * or `{kind: 'fallthrough'}`. The caller has already refused a tool-bearing
 * request without agent mode only when this says so.
 * @param {{worker: object, agentMode: boolean}} ctx
 * @param {object} request a parsed `ChatCompletionRequest`
 * @param {() => object} refusal `tool_call_refusal_answer`
 */
export async function agenticOutcome(ctx, request, refusal) {
  if (!requestsToolExecution(request)) {
    if (ctx.agentMode) {
      await ensureHost(ctx);
      const report = planTextReportFlow(request.messages);
      if (report !== null) return { kind: 'planned', plan: report };
      const answer = suppliedFileAnswer(request.messages);
      if (answer !== null) return {
        kind: 'planned',
        plan: {
          kind: 'final',
          answer
        }
      };
    }
    return {
      kind: 'fallthrough'
    };
  }
  if (!ctx.agentMode) {
    ctx.logger?.log('warn', 'agent.terminal', {
      component: 'agent',
      dialog_id: currentDialogId(),
      reason: 'refusal',
      origin: 'agent_mode_required'
    });
    return {
      kind: 'refused',
      answer: refusal()
    };
  }
  await ensureHost(ctx);
  const owned = requestedToolNames(request);
  const denial = agenticToolPermissionDenial(owned, toolCapability);
  if (denial) {
    ctx.logger?.log('warn', 'agent.terminal', {
      component: 'agent',
      dialog_id: currentDialogId(),
      reason: 'refusal',
      origin: 'package_permission_required'
    });
    return {
      kind: 'refused',
      answer: toolPermissionRefusalAnswer(denial)
    };
  }
  // R1154-1: a shell tool whose schema names its command property something
  // else than `command`/`cmd`/`script` is read through that declared key.
  const messages = projectDeclaredCommandKeys(request.messages, request.tools);
  const scoped = projectAppendContracts(messages, request.tools);
  const { claimsProceduralRequest, handlerRulesTableValue } = await ctx.worker.seedReaders();
  const grounded = groundableToolNames(request, owned, handlerRulesTableValue);
  const plan = await planChatStepResolved(scoped, grounded);
  // Issue #1654: a hosted search tool (Codex `web_search`, the Anthropic
  // `web_search_*` server tool Claude Code's WebSearch sends) is run by the
  // gateway: the solver performs the search itself instead of handing back a
  // call no client executes.
  if (plansOnlyHostedSearch(plan, request.tools)) {
    ctx.logger?.log('debug', 'agent.plan', {
      component: 'agent', dialog_id: currentDialogId(),
      reason: 'hosted_tool_server_side', plan_kind: 'none',
      tools: plan.calls.map(call => call.tool).join(' ')
    });
    return { kind: 'fallthrough' };
  }
  // Issue #1654: once the turn is researching a procedure with the client's
  // web tools, every later round goes back to the solver, whose reroute keeps
  // the research and the answer in the dialog language.
  if ((plan?.kind === 'tool_calls' && plan.calls.length > 0
      && plan.calls.every(call => toolCapability(call.tool) === Capability.Search))
      || (plan !== null && researchingProcedure(request.messages))) {
    const { prompt, history } = chatPromptAndHistory(request.messages);
    if (claimsProceduralRequest(prompt, history)) {
      ctx.logger?.log('debug', 'agent.plan', {
        component: 'agent', dialog_id: currentDialogId(),
        reason: 'procedural_solver', plan_kind: 'none'
      });
      return { kind: 'fallthrough' };
    }
  }
  const terminal = observedPlanTerminal(plan);
  ctx.logger?.log('debug', 'agent.plan', {
    component: 'agent',
    dialog_id: currentDialogId(),
    ...(terminal ?? {
      reason: plan ? 'awaiting_tool_result' : 'Unknown'
    }),
    plan_kind: plan?.kind ?? 'none'
  });
  return plan === null ? {
    kind: 'fallthrough'
  } : {
    kind: 'planned',
    plan
  };
}

/** `command_reroute_plan`: a plan that reroutes the solver's command, or null. */
export async function commandReroutePlan(ctx, request, symbolic) {
  if (!ctx.agentMode || !requestsToolExecution(request)) return null;
  await ensureHost(ctx);
  const toolNames = requestedToolNames(request);
  const rerouted = await planSymbolicCommandReroute(request.messages, toolNames, symbolic);
  if (rerouted) return rerouted;
  const composed = shellComposerStep(request.messages, toolNames, symbolic);
  if (composed !== null) return composed;
  // Issue #1654: a procedure the solver could not verify is researched with the
  // client's own web tools. A hosted tool (Codex `web_search`) is not executed
  // by the client, so it cannot carry this research.
  const executable = toolNames.filter(name => !(request.tools ?? []).some(definition => isHostedToolDefinition(definition, name)));
  const research = planUnverifiedProcedureResearch(request.messages, executable, symbolic);
  if (research) {
    ctx.logger?.log('debug', 'agent.plan', {
      component: 'agent', dialog_id: currentDialogId(),
      reason: 'unverified_procedure_research', plan_kind: research.kind,
      tools: research.kind === 'tool_calls' ? research.calls.map(call => call.tool).join(' ') : ''
    });
  }
  return research;
}

/**
 * Route a symbolic answer composed by the shell composer through the client's
 * real run tool: a `shell_command_compose` answer embeds the composed command,
 * so the response becomes a genuine run_shell_command tool call. A refusal, or
 * a request with no grounded Run tool, reports a structured gap instead of text.
 */
function shellComposerStep(messages, toolNames, symbolic) {
  const intent = typeof symbolic?.intent === 'string' ? symbolic.intent : '';
  if (intent !== 'shell_command_compose' && intent !== 'shell_compose_refusal') return null;
  const command = typeof symbolic.answer === 'string' ? symbolic.answer.trim() : '';
  if (intent === 'shell_compose_refusal' || command === '' || toolFor(toolNames, Capability.Run) === null) {
    return resolvedFinalAnswer(jsonText({
      schema: 'shell-compose-gap/v1',
      intent,
      command,
      reason: intent === 'shell_compose_refusal' ? 'shell_compose_refused' : 'run_tool_unavailable'
    }), FinalDisposition.Gap, 'shell_compose_gap');
  }
  return planShellStep(messages, toolNames, command);
}

function logPlanTerminal(ctx, plan) {
  const terminal = observedPlanTerminal(plan) ?? {
    reason: 'planned_not_executed',
    origin: 'client_execution_pending'
  };
  // A work-item answer is a localized report; its record stays in the log (issue #1560).
  const workItemRecord = workItemRecordOf(plan);
  ctx.logger?.log(terminal.reason === 'success' ? 'info' : 'debug', 'agent.terminal', {
    component: 'agent',
    dialog_id: currentDialogId(),
    ...terminal,
    scope: 'server_response',
    task_delivery: 'Unknown'
  }, workItemRecord === null ? undefined : { work_item_record: workItemRecord });
}
export function logUnclassifiedTerminal(ctx, origin) {
  ctx.logger?.log('debug', 'agent.terminal', {
    component: 'agent',
    dialog_id: currentDialogId(),
    reason: 'Unknown',
    origin,
    scope: 'server_response',
    task_delivery: 'Unknown'
  });
}
function bindPlan(ctx, request, plan, prompt, workspace) {
  if (plan.kind !== 'tool_calls') {
    ctx.logger?.log('debug', 'planning_terminal', {
      component: 'planner',
      state: 'terminal',
      repeat_limit: 3
    }, () => ({answer: String(plan.answer ?? '').slice(0, 4096)}));
    return plan;
  }
  const calls = [];
  for (const call of plan.calls) {
    const args = responseArgumentsForTool(request.tools, call.tool, call.arguments, prompt, workspace);
    const definition = findToolDefinition(request.tools, call.tool);
    const holder = definition?.function ?? definition;
    const schema = holder?.parameters ?? holder?.input_schema;
    let reason = null;
    if (schema) {
      try {
        reason = invalidArguments(JSON.parse(args), schema);
      } catch {
        reason = serverMessage('tool-arguments-invalid-json');
      }
    }
    if (reason) {
      ctx.logger?.log('error', 'tool_argument_binding_failed', {
        component: 'planner',
        tool: call.tool,
        reason: 'argument_validation_failed'
      }, () => ({arguments: args, schema, reason}));
      return {
        kind: 'final',
        answer: agenticMessage('tool-argument-binding-incomplete', {
          tool: call.tool
        })
      };
    }
    ctx.logger?.log('debug', 'tool_call_bound', {
      component: 'planner',
      tool: call.tool,
      repeat_limit: 3,
      state: 'awaiting_client_receipt'
    }, () => ({arguments: args}));
    calls.push({
      ...call,
      arguments: args
    });
  }
  const repeated = repeatedActionStop(request.messages, calls);
  if (repeated) return {
    kind: 'final',
    answer: repeated
  };
  return {
    ...plan,
    calls
  };
}
function messageTokens(messages) {
  return messages.reduce((total, message) => {
    if (typeof message.content === 'string') return total + estimateTokens(message.content);
    return total + message.content.reduce((sum, part) => sum + (typeof part.text === 'string' ? estimateTokens(part.text) : 0), 0);
  }, 0);
}

/** Mirrors `fn tools_this_turn` in rust/src/protocol.rs: the tools the assistant already called since the latest user request. */
function toolsThisTurn(messages) {
  const start = latestUserTurn(messages)?.index ?? 0;
  return messages.slice(start).flatMap((message) => (message.tool_calls ?? []).map((call) => call.function?.name ?? ''));
}

/**
 * `chat_completion_from_plan`.
 * @param {object} ctx
 * @param {object} request a parsed `ChatCompletionRequest`
 * @param {string} prompt
 * @param {object} plan an `AgenticPlan`
 * @param {number} created the response timestamp
 */
export function chatCompletionFromPlan(ctx, request, prompt, plan, created) {
  logPlanTerminal(ctx, plan);
  const promptTokens = messageTokens(request.messages);
  const workspace = clientWorkingDirectory(request.messages);
  plan = bindPlan(ctx, request, plan, prompt, workspace);
  let message;
  let finishReason;
  let completionTokens;
  if (plan.kind === 'tool_calls') {
    const narration = turnActionNarration(prompt, plan.calls, toolsThisTurn(request.messages));
    const toolCalls = plan.calls.map((call, index) => ({
      id: stableId('call', `${prompt}|${request.messages.length}|${index}|${call.tool}|${call.arguments}`),
      type: 'function',
      function: {
        name: call.tool,
        arguments: responseArgumentsForTool(request.tools, call.tool, call.arguments, prompt, workspace)
      }
    }));
    completionTokens = estimateTokens(narration) + toolCalls.reduce((total, call) => total + estimateTokens(call.function.name) + estimateTokens(call.function.arguments)
    , 0);
    message = {
      role: 'assistant',
      content: narration,
      tool_calls: toolCalls
    };
    finishReason = 'tool_calls';
  } else {
    const composed = composeFinalAnswer(request.messages, plan.answer, amendmentSteps(ctx, prompt));
    const answer = composed.answer;
    completionTokens = estimateTokens(answer);
    message = {
      role: 'assistant',
      content: answer,
      tool_calls: []
    };
    const steps = composed.thinking_steps;
    if (steps.length) {
      const reasoning = renderThinkingSteps(steps);
      Object.assign(message, { thinking_steps: steps, reasoning_content: reasoning, reasoning });
    }
    finishReason = 'stop';
  }
  return {
    id: stableId('chatcmpl', prompt),
    object: 'chat.completion',
    created,
    model: resolveModelId(request.model),
    choices: [{
      index: 0,
      message,
      finish_reason: finishReason
    }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens
    }
  };
}
function outputMessage(text) {
  return {
    id: stableId('msg', text),
    type: 'message',
    role: 'assistant',
    content: [{
      type: 'output_text',
      text
    }]
  };
}

/** The output item one planned call becomes on the Responses surface. */
function responseCallItem(request, prompt, workspace, call, index) {
  const {
    tool
  } = call;
  const seed = `${prompt}|${request.messages.length}|${index}|${tool}|${call.arguments}`;
  const args = responseArgumentsForTool(request.tools, tool, call.arguments, prompt, workspace);
  if (tool === 'web_search' && request.tools.some(definition => isHostedToolDefinition(definition, tool))) {
    let query = prompt;
    try {
      const value = JSON.parse(args);
      if (value && typeof value.query === 'string') query = value.query;
    } catch {
      // `serde_json::from_str(..).ok()`: an unparsable argument keeps the prompt.
    }
    const item = {
      id: stableId('ws', seed),
      type: 'web_search_call',
      status: 'completed',
      action: {
        type: 'search',
        query,
        queries: [query]
      }
    };
    return [item, estimateTokens(tool) + estimateTokens(args)];
  }
  if (isCustomResponseTool(request.tools, tool)) {
    const input = customResponseToolInput(request.tools, tool, call.arguments);
    const item = {
      id: stableId('ctc', seed),
      type: 'custom_tool_call',
      call_id: stableId('call', seed),
      name: tool,
      input
    };
    return [item, estimateTokens(tool) + estimateTokens(input)];
  }
  const [name, namespace] = responseToolCallIdentity(request.tools, tool);
  const item = {
    id: stableId('fc', seed),
    type: 'function_call',
    call_id: stableId('call', seed),
    name
  };
  if (namespace !== null) item.namespace = namespace;
  item.arguments = args;
  item.status = 'completed';
  return [item, estimateTokens(tool) + estimateTokens(args)];
}

/**
 * `response_from_plan`.
 * @param {object} ctx
 * @param {object} request a parsed `ResponsesRequest`
 * @param {object} chatRequest its chat projection
 * @param {string} prompt
 * @param {object} plan an `AgenticPlan`
 * @param {number} created the response timestamp
 */
export function responseFromPlan(ctx, request, chatRequest, prompt, plan, created) {
  logPlanTerminal(ctx, plan);
  const inputTokens = messageTokens(chatRequest.messages);
  const workspace = clientWorkingDirectory(chatRequest.messages);
  plan = bindPlan(ctx, chatRequest, plan, prompt, workspace);
  let output;
  let evidenceLinks = [];
  let outputTokens;
  if (plan.kind === 'tool_calls') {
    const narration = turnActionNarration(prompt, plan.calls, toolsThisTurn(chatRequest.messages));
    output = narration === '' ? [] : [outputMessage(narration)];
    outputTokens = estimateTokens(narration);
    plan.calls.forEach((call, index) => {
      const [item, tokens] = responseCallItem(chatRequest, prompt, workspace, call, index);
      output.push(item);
      outputTokens += tokens;
    });
  } else {
    const composed = composeFinalAnswer(chatRequest.messages, plan.answer, amendmentSteps(ctx, prompt));
    const answer = composed.answer;
    const steps = composed.thinking_steps;
    const message = outputMessage(answer);
    if (steps.length) message.thinking_steps = steps;
    output = [message];
    outputTokens = estimateTokens(answer);
    evidenceLinks = steps.map((step) => step.source_event);
  }
  return {
    id: stableId('resp', prompt),
    object: 'response',
    created_at: created,
    status: 'completed',
    formal_ai: answerMetadata(),
    model: resolveModelId(request.model),
    output,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens
    },
    evidence_links: evidenceLinks
  };
}
