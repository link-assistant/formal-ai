import { ownedDeclaredCreateFrame } from './planner/owned_goals.mjs';
import { renderSeededOutcome } from './code_task.mjs';
import {agenticMessage} from './messages.mjs';
import {ownedCreationReadbackCommand} from './progress_command_readback.mjs';
export {ownedCreationReadbackCommand};
/** Positive typed proof shared by creation execution and obligation reconciliation. */
export function ownedCreationObservation(plan, progress) {
  if (plan?.mode !== GeneralPlanMode.LiteralFile || typeof plan.goal !== 'string'
    || typeof plan.target !== 'string' || typeof plan.content !== 'string') return null;
  const frame = ownedDeclaredCreateFrame(plan.goal);
  const mutation = progress.creationMutationFor(plan.target);
  if (frame === null || frame.target !== plan.target || frame.content !== plan.content
    || !mutation?.qualified || !mutation.succeeded || mutation.content !== plan.content) return null;
  const command = ownedCreationReadbackCommand(plan.target);
  const state = progress.creationReadbackFor(mutation, command);
  if (!state.current || state.pendingRead) return null;
  if (state.readAttempt !== null) {
    const attempt = state.readAttempt, observed = attempt.source_read;
    let qualified;
    try { qualified = qualifiedToolAttempt(progress, Capability.Read, JSON.parse(attempt.arguments)); }
    catch { return null; }
    return qualified?.binding === 'exact' && qualified.receiptPresent && attempt.succeeded
      && qualified.detail === attempt.detail && qualified.declaredTool === attempt.tool
      && observed !== null && observed.error === null && observed.complete && observed.source === plan.content
      ? {method: 'read-tool', capability: Capability.Read, target: plan.target, source: observed.source,
        command: null, exitCode: null, sourceRead: observed, tool: attempt.tool, arguments: attempt.arguments}
      : null;
  }
  const receipt = state.commandReceipt;
  return receipt?.qualified && receipt.succeeded && receipt.raw !== null
    && reportedExitCode(receipt.raw) === 0 && !incompleteReceipt(receipt.raw)
    && !harnessReportedFailure(receipt.raw) && observedPayload(receipt.raw) === '(' + plan.content + ')'
    ? {method: 'framed-run', capability: Capability.Run, target: plan.target, source: plan.content,
      command, exitCode: 0, sourceRead: null, tool: null, arguments: null}
    : null;
}

/** A complete creation owns only its target and a fresh independent readback. */
function planOwnedCreationStep(plan, progress, toolNames) {
  if (plan.mode !== GeneralPlanMode.LiteralFile) return null;
  const frame = ownedDeclaredCreateFrame(plan.goal);
  if (frame === null || frame.target !== plan.target || frame.content !== plan.content) return null;
  const finish = (intent, disposition, origin = intent) => resolvedFinalAnswer(
    renderSeededOutcome(intent, plan.goal, plan.target) ?? plan.target, disposition, origin
  );
  const gap = reason => resolvedFinalAnswer(JSON.stringify({
    schema: 'workspace-creation-gap/v1', reason, target: plan.target, completed: false, verified: false
  }), FinalDisposition.Gap, 'workspace-creation-gap');
  const failed = (detail, label = plan.target) => resolvedFinalAnswer(
    renderFailure(label, detail, plan.goal), FinalDisposition.Failure, 'general_change_failed'
  );
  const mismatch = observed => resolvedFinalAnswer(
    generalPlanMismatch(plan, observed), FinalDisposition.Failure, 'general_change_failed'
  );
  const mutation = progress.creationMutationFor(plan.target);
  if (mutation === null) {
    if (progress.attemptedWriteFor(plan.target)) {
      const failure = progress.latestFailure();
      return failed(failure?.raw_receipt ?? failure?.detail ?? agenticMessage('literal-create-write-unobserved'));
    }
    if (progress.attempts.some(attempt => attempt.capability === Capability.Edit
      && typeof attempt.tool === 'string' && isWorkspaceCreationTool(attempt.tool))) {
      return gap('CreationEvidenceUnqualified');
    }
    const write = workspaceCreationTool(toolNames);
    if (write === null) return gap('WriteToolUnavailable');
    if (toolFor([write], Capability.Write) !== null) {
      return planOne(write, writeArguments(plan.target, plan.content));
    }
    const encoded = applyPatchInput(writeArguments(plan.target, plan.content));
    const decoded = canonicalCreation(encoded);
    if (decoded === null || decoded.path !== plan.target || decoded.content !== plan.content) {
      return gap('CreationContentUnrepresentable');
    }
    const preflight = progress.creationPreflightFor(plan.target);
    if (!preflight.attempted) {
      const read = toolFor(toolNames, Capability.Read);
      return read === null ? gap('ReadToolUnavailable') : planOne(read, readArguments(plan.target));
    }
    if (preflight.observation?.absent !== true) {
      return gap(preflight.observation?.complete && preflight.observation.error === null
        ? 'CreationTargetAlreadyExists' : 'CreationPreflightUnverified');
    }
    return planOne(write, writeArguments(plan.target, plan.content));
  }
  if (!mutation.receiptPresent) return gap('CreationReceiptPending');
  if (!mutation.qualified) return gap('CreationEvidenceUnqualified');
  if (!mutation.succeeded) {
    return failed(mutation.attempt?.raw_receipt ?? mutation.attempt?.detail
      ?? agenticMessage('literal-create-write-unobserved'));
  }
  if (mutation.content !== plan.content) return mismatch(mutation.content);
  const readbackCommand = ownedCreationReadbackCommand(plan.target);
  const state = progress.creationReadbackFor(mutation, readbackCommand);
  if (!state.current) {
    if (state.needsFreshRead) {
      const read = toolFor(toolNames, Capability.Read);
      if (read !== null) return planOne(read, readArguments(plan.target));
      const run = toolFor(toolNames, Capability.Run);
      if (run !== null) return planOne(run, jsonText({command: readbackCommand}));
    }
    return gap('CreationEvidenceNotCurrent');
  }
  if (ownedCreationObservation(plan, progress) !== null) {
    return finish('coding_workspace_effect_observed', FinalDisposition.Finding, 'general_change_verified');
  }
  if (state.pendingRead) return gap('CreationReadPending');
  if (state.readAttempt !== null) {
    const observed = state.readAttempt.source_read;
    if (observed === null || observed.error !== null || !observed.complete) {
      return failed(state.readAttempt.detail ?? observed?.error ?? agenticMessage('literal-create-read-incomplete'));
    }
    return observed.source === plan.content
      ? failed(agenticMessage('literal-create-receipt-unbound')) : mismatch(observed.source ?? '');
  }
  const receipt = state.commandReceipt;
  if (receipt !== null) {
    if (!receipt.qualified || !receipt.succeeded || receipt.raw === null
      || reportedExitCode(receipt.raw) !== 0 || incompleteReceipt(receipt.raw)
      || harnessReportedFailure(receipt.raw)) return failed(receipt.raw ?? agenticMessage('literal-create-receipt-unbound'), readbackCommand);
    return mismatch(observedPayload(receipt.raw) ?? '');
  }
  const read = toolFor(toolNames, Capability.Read);
  if (read !== null) return planOne(read, readArguments(plan.target));
  const run = toolFor(toolNames, Capability.Run);
  return run === null ? finish('coding_workspace_written_unverified', FinalDisposition.Gap)
    : planOne(run, jsonText({command: readbackCommand}));
}

import {planRepositoryDocumentation} from './repository_documentation.mjs';
import {planSourceDocumentationStep} from './source_documentation.mjs';
import {planWorkItemBoundaryStep} from './work_item_boundary_candidate.mjs';
// Execution state machine for a composed general change plan
// (rust/src/agentic_coding/general_execution.rs).

import { Capability } from './capability.mjs';
import { appendRecordStep } from './append_contract.mjs';
import { shellCommandTool, toolFor, workspaceCreationTool, isWorkspaceCreationTool } from './capability_router.mjs';
import {canonicalCreation} from './qualified_tool_observation.mjs';
import {applyPatchInput} from './crate/protocol_responses_apply_patch.mjs';
import { attach, requestedIn } from './ci_workflow.mjs';
import { executionRecipeFinalAnswer, planOwnedRecipeRecovery, planSymbolicCommandReroute } from './command_reroute.mjs';
import { mentionsRoleRaw } from './write_lexicon.mjs';
import { normalizePrompt } from './crate/engine.mjs';
import { plainText } from './content.mjs';
import {
  GeneralPlanMode, PLAN_PATH, composeGeneralChangePlan, planLinksNotation, plannedNotExecutedAnswer,
  planResponseLanguage, repositoryWorkReference, shellQuote,
} from './general_planner.mjs';
import { FinalDisposition, finalAnswer, jsonText, planOne, resolvedFinalAnswer, writeArguments } from './plan.mjs';
import { guardedStep, isGuardRead } from './literal_write_guard.mjs';
import { Progress, isWorkItemRead, qualifiedToolAttempt } from './progress.mjs';
import { failedVerification, harnessReportedFailure, observedPayload, reportedExitCode, renderFailure, commandArgument, incompleteReceipt } from './tool_result.mjs';
import { fill } from './work_item_steps.mjs';
import { workItemPageText } from './work_item_page.mjs';
import { reportedWorkItemFinal, workItemRecordFinal, workItemRecordOf } from './work_item_report.mjs';
import { observedFinalResult } from './final_result.mjs';
import { collectWorkItemAttachments, attachmentTranscription } from './work_item_attachments.mjs';
import { workItemReferences, searchActions, attemptFor } from './work_item_references.mjs';
import { workItemLeads } from './work_item_leads.mjs';
import { planObservedDocumentation } from './observed_documentation.mjs';
import { sha256Hex } from './crate/source_fetch.mjs';
import { observedRecoveryCommand, planRecovery } from './prerequisite_recovery.mjs';
import { programContractAnswer } from './crate/coding_program_contract.mjs';
import { evidenceRequirements, missingAttachmentOutcome, planWorkItemEvidence, workItemEvidencePaths } from './work_item_evidence.mjs';
import { unbindCitedRecipe } from './work_item_citations.mjs';
import { fencedBlock, LINO_FENCE_LANGUAGE } from './crate/issue_report.mjs';
import { localizedResponse } from './crate/seed.mjs';
import { isAsciiDigit, splitWhitespace, trim, trimEndMatches, charIn } from './write_str.mjs';

/**
 * Mirrors `fn plan_general_change_step`.
 * @param {Array<object>} messages
 * @param {Array<string>} toolNames
 * @param {object} plan a `GeneralChangePlan` (general_planner.mjs)
 */
export function planGeneralChangeStep(messages, toolNames, plan) {
  return generalChangeStep(messages, toolNames, plan, false);
}

/** A retrieved issue can require attachment evidence on a read-only client. */
export function planAttachmentWorkItemContinuation(messages, toolNames, plan) {
  if (plan.mode !== GeneralPlanMode.RepositoryWorkItem) return null;
  const progress = Progress.scan(messages);
  const objective = repositoryWorkItemObjective(plan, progress);
  if (objective === null) return null;
  const urls = workItemLeads(objective, plan.target).attachments;
  return urls.length ? planAttachedWorkItem(objective, messages, toolNames, plan.target, progress, urls) : null;
}

/** Mirrors `fn general_change_step` when the work item has been resolved. */
export function planWorkItemChangeStep(messages, toolNames, plan) {
  return generalChangeStep(messages, toolNames, plan, true);
}

const command = (text) => jsonText({ command: text });

/** A work-item session's terminal is a localized report, never JSON (issue #1560). */
function generalChangeStep(messages, toolNames, plan, resolvedFromWorkItem) {
  const step = changeStep(messages, toolNames, plan, resolvedFromWorkItem);
  return resolvedFromWorkItem || plan.mode === GeneralPlanMode.RepositoryWorkItem ? reportedWorkItemFinal(step, plan.goal ?? '') : step;
}

function changeStep(messages, toolNames, plan, resolvedFromWorkItem) {
  // A literal-file write reads its target first unless the request names a
  // whole-file write, and never replaces an existing file unasked (PR #1188 T96).
  const guarded = guardedStep(plan, messages, toolNames);
  if (guarded !== null) return guarded;
  const progress = Progress.scan(messages);
  const creation = planOwnedCreationStep(plan, progress, toolNames);
  if (creation !== null) return creation;
  if (plan.mode === GeneralPlanMode.RepositoryWorkItem) {
    const objective = repositoryWorkItemObjective(plan, progress);
    if (objective !== null) {
      const urls = workItemLeads(objective, plan.target).attachments;
      const step = urls.length
        ? planAttachedWorkItem(objective, messages, toolNames, plan.target, progress, urls)
        : planWorkItemDocumentation(objective, messages, toolNames, plan.target);
      if (step !== null) return step;
    }
  }
  const recoveryCommand = observedRecoveryCommand(messages);
  if (recoveryCommand !== null) {
    const output = progress.latestRunOutputFor(recoveryCommand);
    const recovery = planRecovery(messages, toolNames, recoveryCommand, reportedExitCode(output), output);
    if (recovery !== null) return recovery;
  }
  const latestFailure = progress.latestFailure();
  if (plan.mode === GeneralPlanMode.RepositoryWorkItem && latestFailure?.capability === Capability.Run) {
    const objective = repositoryWorkItemObjective(plan, progress);
    const answer = objective === null ? null : workItemSolverAnswer(objective);
    // A recovery repairs only a program an obligation asked for (issue #1562).
    if (answer !== null) unbindCitedRecipe(answer, objective);
    const owned = answer === null ? null : planOwnedRecipeRecovery(messages, toolNames, answer, objective);
    if (owned !== null) return owned;
  }
  // Only a failed lookup generated for this issue can stand in for a failed
  // glob. A failed implementation or verification command stays fatal.
  const failedLookup = objective => workItemReferences(objective, plan.target).some(reference =>
    !reference.external && searchActions(reference, toolNames).some(action => attemptFor(progress, action) === latestFailure));
  const workItemUnreadable = plan.mode === GeneralPlanMode.RepositoryWorkItem
    && latestFailure !== null
    && (latestFailure.capability === Capability.Fetch || isWorkItemRead(latestFailure)
      // The evidence queue consumes failed observations and advances to the next binding.
      || [Capability.Read, Capability.Glob].includes(latestFailure.capability) && repositoryWorkItemObjective(plan, progress) !== null
      || latestFailure.capability === Capability.Run && failedLookup(repositoryWorkItemObjective(plan, progress) ?? ''));
  const targetMissing = latestFailure !== null && isGuardRead(plan,
    latestFailure.arguments === null || latestFailure.arguments === undefined ? null : toolArgumentPath(latestFailure.arguments),
    latestFailure.capability);
  const eventMissing = latestFailure !== null && latestFailure.capability === Capability.Read
    && toolArgumentPath(latestFailure.arguments) === PLAN_PATH && progress.sourceReadFor(PLAN_PATH)?.absent === true;
  const failure = workItemUnreadable || targetMissing || eventMissing ? null : latestFailure;
  if (failure) {
    if (failure.capability === Capability.Write) {
      const path = failure.arguments === null || failure.arguments === undefined ? null : toolArgumentPath(failure.arguments);
      if (path === PLAN_PATH) {
        const event = planLinksNotation(plan);
        const append = appendRecordStep(messages, toolNames, PLAN_PATH, event, event.split('\n')[1]);
        if (append?.kind === 'refused') return unverifiedPlanEvent(plan);
      }
      const readTool = toolFor(toolNames, Capability.Read);
      if (path !== null && readTool && progress.failedWriteCountFor(path) === 1) {
        return planOne(readTool, readArguments(path));
      }
      const writeTool = toolFor(toolNames, Capability.Write);
      if (path === PLAN_PATH && plan.mode === GeneralPlanMode.LiteralFile && !readTool
        && progress.failedWriteCountFor(PLAN_PATH) === 1 && writeTool) {
        return planOne(writeTool, writeArguments(plan.target, plan.content));
      }
      const runTool = shellCommandTool(toolNames);
      if (plan.mode !== GeneralPlanMode.RepositoryWorkItem && trim(plan.verification_command) !== ''
        && progress.runCountFor(plan.verification_command) === 0 && runTool) {
        return planOne(runTool, command(plan.verification_command));
      }
      return resolvedFinalAnswer(renderFailure(path ?? 'write', failure.detail, plan.goal), FinalDisposition.Failure, 'tool_failure');
    }
    if (failure.capability === Capability.Run) {
      const output = progress.latestRunOutputFor(plan.verification_command);
      const report = output === null || output === undefined
        ? null
        : failedVerification([output], plan.verification_command, plan.goal);
      if (report !== null && report !== undefined) return resolvedFinalAnswer(report, FinalDisposition.Failure, 'tool_failure');
      if (failure.arguments !== null) {
        const failedCommand = commandArgument(failure.arguments);
        const bound = failedCommand === null ? null
          : qualifiedToolAttempt(progress, Capability.Run, JSON.parse(failure.arguments));
        if (bound?.binding === 'exact' && failedCommand !== null) {
          return resolvedFinalAnswer(renderFailure(failedCommand, failure.detail, plan.goal), FinalDisposition.Failure, 'tool_failure');
        }
      }
    }
    const previous = progress.previousAttempt();
    const recoveringMissingWrite = failure.capability === Capability.Read
      && Boolean(previous) && previous.capability === Capability.Write && !previous.succeeded;
    if (!recoveringMissingWrite) {
      return resolvedFinalAnswer(renderFailure(capabilityLabel(failure.capability), failure.detail, plan.goal), FinalDisposition.Failure, 'tool_failure');
    }
  }
  const previous = progress.previousAttempt();
  const recoveringWrite = progress.last() === Capability.Read
    && Boolean(previous) && previous.capability === Capability.Write && !previous.succeeded;
  if (recoveringWrite) {
    const tool = toolFor(toolNames, Capability.Write);
    const args = previous.arguments;
    if (tool && args !== null && args !== undefined) return planOne(tool, args);
  }
  if (plan.mode === GeneralPlanMode.RepositoryWorkItem) {
    const fetched = repositoryWorkItemObjective(plan, progress);
    if (fetched !== null) {
      const step = planWorkItemExecution(fetched, messages, toolNames, plan.target);
      if (step) return step;
    } else {
      const step = planWorkItemRead(messages, toolNames, plan.target, progress);
      if (step) return step;
    }
    const report = workItemReadFailureReport(plan, progress);
    if (report !== null) return resolvedFinalAnswer(report, FinalDisposition.Failure, 'tool_failure');
    // A read or an unsupported implementation is not an executed change.
    // Keep this gap explicit and avoid writing a plan into the caller's Git tree.
    return resolvedFinalAnswer(plannedNotExecutedAnswer({ ...plan, goal: fetched ?? plan.target }),
      FinalDisposition.Gap, 'work_item_execution_unavailable');
  }
  const event = planEventStep(plan, progress, toolNames, messages);
  if (event.kind === 'pending') return event.plan;
  const writeTool = toolFor(toolNames, Capability.Write);
  if (writeTool && plan.mode === GeneralPlanMode.LiteralFile && !progress.successfulWriteFor(plan.target)) {
    return planOne(writeTool, writeArguments(plan.target, plan.content));
  }
  const runTool = shellCommandTool(toolNames);
  if (runTool) {
    if (plan.mode === GeneralPlanMode.CommandOutput) {
      const generation = plan.steps[1]?.command ?? null;
      if (generation !== null) {
        if (progress.successfulRunCountFor(generation) === 0) return planOne(runTool, command(generation));
        if (progress.successfulRunCountFor(plan.verification_command) === 0) {
          return planOne(runTool, command(plan.verification_command));
        }
      }
    } else if (plan.mode === GeneralPlanMode.LiteralFile && progress.successfulRunCountFor(plan.verification_command) === 0) {
      return planOne(runTool, command(plan.verification_command));
    }
  }
  if (event.kind === 'unavailable') {
    return resolvedFinalAnswer(generalPlanUnverified({ ...plan, target: PLAN_PATH, verification_command: 'cat ' + PLAN_PATH }),
      FinalDisposition.Gap, 'auxiliary_event_unavailable');
  }
  return finishGeneralChange(plan, progress, resolvedFromWorkItem);
}

// The event stream is an observed artifact: generic Write replaces bytes, so
// read its previous contents before composing an append and verify afterwards.
function planEventAppendCommand(plan) {
  const event = planLinksNotation(plan);
  const identity = event.split('\n')[1];
  const path = shellQuote(PLAN_PATH);
  return fill('plan-event-append-command', [['{lock_path}', shellQuote(PLAN_PATH + '.lock')], ['{path}', path], ['{identity}', shellQuote(identity)], ['{event}', shellQuote(event)]]);
}

function unverifiedPlanEvent(plan) {
  return finalAnswer(generalPlanUnverified({ ...plan, target: PLAN_PATH, verification_command: 'cat ' + PLAN_PATH }));
}

function planEventStep(plan, progress, toolNames, messages) {
  const event = planLinksNotation(plan);
  const identity = event.split('\n')[1];
  const read = toolFor(toolNames, Capability.Read);
  const write = toolFor(toolNames, Capability.Write);
  const run = shellCommandTool(toolNames);
  const leaf = run === null ? null : run.split('__').pop().split(/[./:]/u).pop().toLowerCase();
  const atomicShell = leaf !== null && splitWhitespace(fill('plan-event-shell-aliases', [])).includes(leaf);
  if (read && write && !atomicShell) {
    const observation = progress.sourceReadFor(PLAN_PATH);
    if (observation !== null && observation.error === null && !observation.complete) return { kind: 'unavailable' };
    const prior = observation !== null && observation.complete ? observation.source : null;
    const expected = progress.successfulWriteContentFor(PLAN_PATH);
    if (expected !== null) {
      if (prior !== null && prior.startsWith(expected)) return { kind: 'observed' };
      if (progress.last() === Capability.Read
        && toolArgumentPath(progress.latestSuccessfulArguments(Capability.Read)) === PLAN_PATH) return { kind: 'pending', plan: unverifiedPlanEvent(plan) };
      return { kind: 'pending', plan: planOne(read, readArguments(PLAN_PATH)) };
    }
    if (prior !== null && prior.split('\n').includes(identity)) return prior.includes(event) ? { kind: 'observed' } : { kind: 'pending', plan: unverifiedPlanEvent(plan) };
    const failure = progress.latestFailure();
    const missing = failure !== null && failure.capability === Capability.Read
      && toolArgumentPath(failure.arguments) === PLAN_PATH && progress.sourceReadFor(PLAN_PATH)?.absent === true;
    if (prior === null && !missing) return { kind: 'pending', plan: planOne(read, readArguments(PLAN_PATH)) };
    const before = prior ?? '';
    const separator = before !== '' && !before.endsWith('\n') ? '\n' : '';
    return { kind: 'pending', plan: planOne(write, writeArguments(PLAN_PATH, before + separator + event)) };
  }
  // A declared append provider has its own exact receipt contract even when a shell is available.
  const appended = appendRecordStep(messages, toolNames, PLAN_PATH, event, identity);
  if (appended?.kind === 'refused') return { kind: 'pending', plan: unverifiedPlanEvent(plan) };
  if (appended !== null) return appended;
  if (!run || !atomicShell) return { kind: 'unavailable' };
  const append = planEventAppendCommand(plan);
  if (progress.successfulRunCountFor(append) === 0) return { kind: 'pending', plan: planOne(run, command(append)) };
  const raw = progress.latestSuccessfulRunOutputFor(append);
  const observed = raw === null ? null : observedPayload(raw);
  return observed !== null && observed.includes(trim(event))
    ? { kind: 'observed' } : { kind: 'pending', plan: unverifiedPlanEvent(plan) };
}

function planWorkItemDocumentation(task, messages, tools, workItem) {
  return planRepositoryDocumentation(task, messages, tools, workItem)
    ?? planSourceDocumentationStep(task, messages, tools, workItem)
    ?? planWorkItemBoundaryStep(task, messages, tools, workItem, workItemEvidencePaths);
}

function planAttachedWorkItem(task, messages, tools, workItem, progress, urls) {
  const attachment = collectWorkItemAttachments(task, workItem, urls, progress, tools);
  if (attachment.step !== null) return attachment.step;
  const requirements = evidenceRequirements(task, urls, attachment.unresolved);
  const dependent = requirements.filter(row => row.attachmentDependencies && row.status !== 'blocked_missing_evidence');
  let transcription = dependent.map(row => attachmentTranscription(row, attachment.observations)).find(value => value !== null);
  const independent = requirements.filter(row => row.status !== 'citation' && !row.attachmentDependencies);
  const independentTask = independent.map(row => row.text).join('\n\n');
  const creationRequirement = independent.find(row => ownedDeclaredCreateFrame(row.text) !== null);
  const creationPlan = creationRequirement === undefined ? null : composeGeneralChangePlan(creationRequirement.text);
  const planIndependent = () => independentTask
    ? planWorkItemDocumentation(independentTask, messages, tools, workItem)
      ?? (creationPlan === null ? null : planWorkItemChangeStep(messages, tools, creationPlan))
      ?? planWorkItemExecution(independentTask, messages, tools, workItem, false)
    : null;
  const blocked = requirements.some(row => row.status === 'blocked_missing_evidence');
  let step = null;
  if (blocked) {
    step = planIndependent();
    if (step !== null) transcription = undefined;
  }
  if (step === null && transcription) {
    step = planObservedDocumentation(task, messages, tools, {
      sources: [], target: transcription.target, authority: 'owned', attachmentSource: true, workItem,
    }, (_sources, guide) => ({
      content: guide.includes(transcription.block) ? guide : guide + '\n\n' + transcription.block,
      binding: { kind: 'attachment-transcription', sources: transcription.sources },
    }));
  } else if (step === null && !blocked) {
    step = planIndependent();
  }
  if (step === null) return planWorkItemEvidence(task, messages, tools, workItem);
  if (step.kind !== 'final') return step;
  const record = workItemRecordOf(step) ?? {};
  const result = observedFinalResult(step);
  // An accepted independent action does not end the remaining evidence reads.
  const evidenceStep = blocked ? planWorkItemEvidence(task, messages, tools, workItem) : null;
  if (evidenceStep?.kind === 'tool_calls') return evidenceStep;
  const evidence = workItemRecordOf(evidenceStep);
  const transcriptionVerified = transcription && ['UsefulCandidateReadbackVerified', 'VerifiedNoOp'].includes(record.reason);
  const verifiedIndependent = new Set((record.requirements ?? []).filter(row => row.status === 'verified').map(row => row.text));
  const ownedCreation = !transcription && result?.origin === 'general_change_verified'
    ? ownedCreationObservation(creationPlan, progress) : null;
  if (ownedCreation) verifiedIndependent.add(creationRequirement.text);
  for (const row of requirements) {
    if ((transcriptionVerified && row === transcription.requirement)
      || (!row.attachmentDependencies && verifiedIndependent.has(row.text))) row.status = 'verified';
  }
  const outcome = missingAttachmentOutcome(requirements);
  const verified = requirements.some(row => row.status === 'verified');
  const complete = verified && requirements.every(row => ['verified', 'citation'].includes(row.status));
  return workItemRecordFinal({
    ...record,
    schema: 'repository-work-item-evidence/v1',
    workItem, taskIdentity: sha256Hex(task),
    reason: outcome.terminalState ?? record.reason ?? result?.origin ?? 'IndependentWorkUnverified',
    ...outcome,
    requirements,
    observations: [...attachment.observations, ...(record.observations ?? []),
      ...(ownedCreation ? [{ path: ownedCreation.target, complete: true, sourceIdentity: sha256Hex(ownedCreation.source) }] : []),
      ...(evidence?.observations ?? []).filter(row => row.kind !== 'attachment' && (!row.path
        || (row.path !== ownedCreation?.target && !(record.observations ?? []).some(observation => row.path === observation.path))))],
    unresolved: [...attachment.unresolved, ...(record.unresolved ?? []),
      ...(evidence?.unresolved ?? []).filter(row => row.kind !== 'attachment')],
    ...(complete ? { remainingWork: [] } : {}),
    effects: ownedCreation ? [{ path: ownedCreation.target, kind: 'create' }] : record.effects ?? [],
    authored: Boolean(record.authored || ownedCreation),
    verified, complete,
    ...(record.reason === undefined ? {} : { observedChangeReason: record.reason }),
  }, task, outcome.terminalState ? FinalDisposition.Gap : complete ? FinalDisposition.Finding : result?.disposition ?? FinalDisposition.Gap,
  'repository_work_item_attachment_evidence');
}

/**
 * Mirrors `fn plan_work_item_execution`.
 *
 * Partial: rust/src/solver.rs `UniversalSolver::default().solve` is consulted
 * only for the `execution_recipe` its answer carries. The solver's first
 * recipe-bearing arm, `coding::program_contract::answer`, is ported
 * (crate/coding_program_contract.mjs) and used here; the later catalog
 * `write_program` recipe arm is native-only, so a work item only that arm
 * would answer falls through to the literal-file composer.
 */
function planWorkItemExecution(objective, messages, toolNames, workItem, collectEvidence = true) {
  const answer = workItemSolverAnswer(objective);
  // A program is written only for an obligation of the work item, never for a span it merely cites (issue #1562).
  const unbound = answer ? unbindCitedRecipe(answer, objective) : null;
  if (answer && answer.execution_recipe && requestedIn(objective)) attach(answer.execution_recipe, objective);
  const step = answer ? planSymbolicCommandReroute(messages, toolNames, answer, objective) : null;
  if (step) return step;
  const executable = composeGeneralChangePlan(objective);
  if (!executable || executable.mode === GeneralPlanMode.RepositoryWorkItem) return collectEvidence ? planWorkItemEvidence(objective, messages, toolNames, workItem, unbound) : null;
  return planWorkItemChangeStep(messages, toolNames, executable);
}

function workItemSolverAnswer(objective) {
  return programContractAnswer(objective);
}

function planWorkItemRead(messages, toolNames, target, progress) {
  const fetch = toolFor(toolNames, Capability.Fetch);
  const run = shellCommandTool(toolNames);
  if (!progress.attemptedWorkItemReadOf(target) && run) return planOne(run, command(issueViewCommand(target)));
  if (!progress.attemptedFetchOf(target) && fetch) return planOne(fetch, workItemFetchArguments(target));
  if (run) {
    for (const fallback of [issueRestReadCommand(target), issueApiReadCommand(target)]) {
      if (fallback !== null && !progress.hasRun(fallback)) return planOne(run, command(fallback));
    }
  }
  const preparedPull = preparedPullReference(messages);
  if (preparedPull !== null && preparedPull !== target && !progress.attemptedFetchOf(preparedPull) && fetch) {
    return planOne(fetch, workItemFetchArguments(preparedPull));
  }
  return null;
}

function preparedPullReference(messages) {
  const user = [...messages].reverse().find((message) => message.role.toLowerCase() === 'user');
  if (!user) return null;
  for (const token of splitWhitespace(plainText(user.content))) {
    const reference = repositoryWorkReference(token);
    if (reference !== null && reference.split('/').reverse()[1] === 'pull') return reference;
  }
  return null;
}

function workItemFetchArguments(target) {
  return jsonText({ url: target, format: 'text', prompt: fill('issue_fetch_prompt', []) });
}

/** Mirrors `fn issue_view_command`. @param {string} target */
export function issueViewCommand(target) {
  const kind = trimEndMatches(target, charIn('/')).split('/').reverse()[1] === 'pull' ? 'pr' : 'issue';
  return fill('issue_view_command', [['{kind}', kind], ['{target}', shellQuote(target)]]);
}

function restSegments(target) {
  const segments = trimEndMatches(target, charIn('/')).split('/').reverse();
  if (segments.length < 4) return null;
  const [number, kindSegment, repo, owner] = segments;
  let kind;
  if (kindSegment === 'issue' || kindSegment === 'issues') kind = 'issues';
  else if (kindSegment === 'pull' || kindSegment === 'pulls') kind = 'pulls';
  else return null;
  if (!number || !Array.from(number).every(isAsciiDigit)) return null;
  return [owner, repo, kind, number];
}

function restCommand(key, target) {
  const segments = restSegments(target);
  if (!segments) return null;
  const [owner, repo, kind, number] = segments;
  return fill(key, [['{owner}', owner], ['{repo}', repo], ['{kind}', kind], ['{number}', number]]);
}

function issueRestReadCommand(target) {
  return restCommand('issue_rest_read_command', target);
}

function issueApiReadCommand(target) {
  return restCommand('issue_api_read_command', target);
}

function workItemReadFailureReport(plan, progress) {
  if (!progress.failedWorkItemReadOf(plan.target)) return null;
  const attempts = progress.workItemReadAttempts(plan.target);
  if (!attempts.length) return null;
  return fill('read_failed_report', [['{target}', plan.target], ['{attempts}', attempts.join('\n')]]);
}

function repositoryWorkItemObjective(plan, progress) {
  // Prefer the latest usable matching observation; never use an unrelated PR
  // or a GitHub navigation page as a program specification.
  for (const [url, raw] of [...progress.fetched_pages].reverse()) {
    if (url !== plan.target) continue;
    let text = trim(raw);
    try {
      let data = JSON.parse(text);
      // MCP's structured result is source data, not its display placeholder.
      // The shared normalizer still vetoes an explicitly failed envelope.
      if (data && Array.isArray(data.content) && data.content.every(part => part?.type === 'text' && typeof part.text === 'string')
        && Object.hasOwn(data, 'structuredContent')) {
        if (observedPayload(raw) === null) continue;
        const structured = data.structuredContent;
        let record = structured && typeof structured === 'object' && Object.hasOwn(structured, 'content') ? structured.content : structured;
        if (typeof record === 'string') {
          try { record = JSON.parse(record); } catch { continue; }
        }
        if (!record || typeof record !== 'object' || typeof record.body !== 'string') continue;
        // Two explicit work items cannot silently select different tasks.
        const conflicts = other => typeof other?.body === 'string' && (other.body !== record.body
          || typeof other.title === 'string' && typeof record.title === 'string' && other.title !== record.title);
        if ([data, structured].some(conflicts)) continue;
        const conflicting = data.content.some(part => {
          try { return conflicts(JSON.parse(part.text)); }
          catch { return false; }
        });
        if (conflicting) continue;
        data = record;
      }
      if (!data || typeof data !== 'object' || typeof data.body !== 'string') continue;
      text = [typeof data.title === 'string' ? data.title : '', data.body].filter(Boolean).join('\n\n');
    } catch {
      // gh's title/body text is already extracted; raw HTML is not.
      if (/^\s*(?:<!doctype\s+html|<html\b)/iu.test(text)
        || /<body\b|<nav\b|<script\b/iu.test(text)) continue;
      // A fetched page keeps its title and body; a page without a body is
      // rejected so the REST and gh api reads run instead (issue #1560).
      const page = workItemPageText(text);
      if (page === null) continue;
      text = page;
    }
    if (trim(text) !== '') return text;
  }
  return null;
}

// Exact declared literal data is evidence, even when its words describe failures.
// Explicit harness errors and nonzero exit status still veto completion.
function literalVerificationMatches(plan, output) {
  return plan.mode === GeneralPlanMode.LiteralFile && output !== null && output !== undefined
    && !harnessReportedFailure(output) && [null, 0].includes(reportedExitCode(output))
    && trim(output) === trim(plan.content);
}

function finishGeneralChange(plan, progress, resolvedFromWorkItem) {
  if (plan.mode === GeneralPlanMode.RepositoryWorkItem) return resolvedFinalAnswer(plannedNotExecutedAnswer(plan), FinalDisposition.Gap, 'planned_not_executed');
  const latest = progress.latestRunOutputFor(plan.verification_command);
  const report = latest === null || latest === undefined || literalVerificationMatches(plan, latest)
    ? null
    : failedVerification([latest], plan.verification_command, plan.goal);
  if (report !== null && report !== undefined) return resolvedFinalAnswer(report, FinalDisposition.Failure, 'tool_failure');
  if (progress.successfulRunCountFor(plan.verification_command) === 0) return resolvedFinalAnswer(generalPlanUnverified(plan), FinalDisposition.Gap, 'planned_not_executed');
  if (plan.mode === GeneralPlanMode.LiteralFile) {
    const output = progress.latestSuccessfulRunOutputFor(plan.verification_command);
    const observed = output === null || output === undefined ? null : observedPayload(output);
    if (!literalVerificationMatches(plan, output)
      && (observed === null || observed === undefined || trim(observed) !== trim(plan.content))) {
      return resolvedFinalAnswer(generalPlanMismatch(plan, observed ?? ''), FinalDisposition.Failure, 'verification_mismatch');
    }
  }
  if (resolvedFromWorkItem && plan.mode === GeneralPlanMode.LiteralFile) {
    return resolvedFinalAnswer(workItemCompletion(plan, progress), FinalDisposition.Finding, 'work_item_verified');
  }
  return resolvedFinalAnswer(generalPlanCompleted(plan), FinalDisposition.Finding, 'general_change_verified');
}

function workItemCompletion(plan, progress) {
  const recipe = {
    language: 'text',
    source: plan.content,
    path: plan.target,
    supporting_files: [],
    commands: [plan.verification_command],
  };
  const output = progress.latestSuccessfulRunOutputFor(plan.verification_command);
  return executionRecipeFinalAnswer(recipe, output === null || output === undefined ? [] : [output], null);
}

function generalPlanCompleted(plan) {
  const language = planResponseLanguage(plan);
  return (localizedResponse('general_plan_completed', language) ?? '')
    .split('{target}').join(plan.target)
    .split('{command}').join(plan.verification_command)
    .split('{plan_path}').join(PLAN_PATH)
    .split('{plan}').join(fencedBlock(LINO_FENCE_LANGUAGE, planLinksNotation(plan)));
}

function toolArgumentPath(args) {
  let value;
  try {
    value = JSON.parse(args);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  for (const key of ['path', 'filePath', 'file_path']) {
    if (typeof value[key] === 'string') return value[key];
  }
  return null;
}

function readArguments(path) {
  return jsonText({ path, filePath: path, file_path: path });
}

const CAPABILITY_LABELS = Object.freeze({
  search: 'search', fetch: 'fetch', read: 'read', write: 'write', edit: 'edit', run: 'run', grep: 'grep',
  glob: 'glob', list_dir: 'list directory', todo: 'todo', subagent: 'subagent', read_many: 'read many',
  multi_edit: 'multi-edit', ask_user: 'ask user',
});

function capabilityLabel(capability) {
  return CAPABILITY_LABELS[capability];
}

function generalPlanMismatch(plan, observed) {
  const language = planResponseLanguage(plan);
  const expected = plan.mode === GeneralPlanMode.RepositoryWorkItem ? planLinksNotation(plan) : plan.content;
  return (localizedResponse('general_plan_verification_mismatch', language) ?? '')
    .split('{target}').join(plan.target)
    .split('{expected}').join(trim(expected))
    .split('{observed}').join(trim(observed));
}

function generalPlanUnverified(plan) {
  const language = planResponseLanguage(plan);
  return (localizedResponse('general_plan_unverified', language) ?? '')
    .split('{target}').join(plan.target)
    .split('{command}').join(plan.verification_command);
}
