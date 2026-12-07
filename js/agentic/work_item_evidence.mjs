import { observedManifestFacts } from './source_manifest_facts.mjs';
// Bounded repository observations before an unsupported work-item execution gap.
// Native twin: rust/src/agentic_coding/work_item_evidence.rs.
import { Progress } from './progress.mjs';
import { Capability } from './capability.mjs';
import { toolFor } from './capability_router.mjs';
import { FinalDisposition, planOne, plannedCall, toolCalls, jsonText } from './plan.mjs';
import { sha256Hex } from './crate/source_fetch.mjs';
import { userReadPolicyBlocksPlan } from './file_read/ownership.mjs';
import { workItemRequirements } from './work_item_requirements.mjs';
import { attachmentRequirements, collectWorkItemAttachments } from './work_item_attachments.mjs';
import { isCitation, obligationText } from './work_item_citations.mjs';
import { refusal, workItemRecordFinal } from './work_item_report.mjs';
import { clientWorkingDirectory } from './content.mjs';
import { currentDirectory } from './host.mjs';
import {
  attemptFor, productName, rankedCandidates, readAttemptFor, readOutcome, samePath, searchActions, searchMatches,
  workItemEvidencePaths, workItemReferences, workItemRepository, workspaceRoots, MAXIMUM_CANDIDATE_READS
} from './work_item_references.mjs';
import {
  MAXIMUM_DOCUMENTS, MAXIMUM_RELATED_PAGES, documentAction, documentAttemptFor, symbolActions, symbolAttemptFor, symbolMatches,
  workItemLeads, workItemSymbols
} from './work_item_leads.mjs';

export { workItemEvidencePaths };

const MAXIMUM_PAGE_FETCHES_PER_TURN = 4;
const MAXIMUM_WORKFLOW_SOURCES = 8;
const WORKFLOW_RUN = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/actions\/runs\/([1-9][0-9]*)$/u;
const WORKFLOW_PATH = /^\.github\/workflows\/[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml$/u;

/** An Actions citation can provide structured evidence about a workflow in this repository. */
function repositoryWorkflowRun(url, repository) {
  const matched = WORKFLOW_RUN.exec(url);
  if (!matched || matched[0] !== url || matched[1].toLowerCase() !== repository) return null;
  return { id: matched[2], url, repository, apiUrl: `https://api.github.com/repos/${repository}/actions/runs/${matched[2]}` };
}

/** Use complete machine data with the identity of the original cited run. */
function workflowRunRecord(run, attempt) {
  if (run === null || !attempt?.succeeded) return null;
  const text = String(attempt.detail ?? '');
  if (new TextEncoder().encode(text).length > 262144) return null;
  let record;
  try { record = JSON.parse(text); } catch { return null; }
  if (!Number.isSafeInteger(record?.id) || String(record.id) !== run.id || record.html_url !== run.url
    || typeof record.repository?.full_name !== 'string' || record.repository.full_name.toLowerCase() !== run.repository
    || typeof record.head_sha !== 'string' || record.head_sha.length !== 40 || !/^[0-9a-f]{40}$/u.test(record.head_sha)) return null;
  return record;
}

/** Keep the failing run's revision distinct from the current checkout's source digest. */
function workflowSource(run, record) {
  if (record?.status !== 'completed' || !['failure', 'timed_out', 'startup_failure'].includes(record.conclusion)
    || typeof record.head_repository?.full_name !== 'string' || record.head_repository.full_name.toLowerCase() !== run.repository
    || typeof record.path !== 'string' || WORKFLOW_PATH.exec(record.path)?.[0] !== record.path) return null;
  return { path: record.path, runHeadSha: record.head_sha };
}

/** The host root a relative read falls back to when the client names no workspace. */
function hostRoot() {
  try { return currentDirectory(); } catch { return null; }
}

/** The terminal reason of a work item that names no repository file, from what its leads left unresolved. */
function leadReason(leads, symbols, unresolved, incomplete) {
  if (!leads.attachments.length && !leads.documents.length && !leads.related.length && !symbols.length) return 'NoRepositoryReference';
  if (unresolved.length && unresolved.every(row => row.reason === 'RelatedPageNotRead')) return 'RelatedEvidenceUnread';
  if (unresolved.length && unresolved.every(row => row.kind === 'attachment')) return 'AttachmentEvidenceUnavailable';
  if (unresolved.some(row => row.kind === 'document' || row.kind === 'related')) return 'ExternalEvidenceUnavailable';
  if (unresolved.length) return 'UnresolvedReferences';
  return incomplete ? 'IncompleteSourceObservation' : 'EvidenceCollected';
}

/** A call-shaped compound identifier: `sameMeaning(a, b)`, `same_meaning(`. */
const INTERFACE_CALL = /(?:^|[^A-Za-z0-9_.:])([a-z][a-z0-9]*(?:[A-Z][A-Za-z0-9]*|_[a-z0-9]+)+)\s*\(/gmu;
const MAXIMUM_INTERFACES = 8;

/** Mirrors `fn requested_interfaces`: call-shaped identifiers the requirements name, each once. */
export function requestedInterfaces(requirements) {
  const names = [];
  for (const requirement of requirements) {
    for (const match of String(requirement?.text ?? '').matchAll(INTERFACE_CALL)) {
      if (!names.includes(match[1]) && names.length < MAXIMUM_INTERFACES) names.push(match[1]);
    }
  }
  return names;
}

/**
 * Mirrors `fn evidence_gap`: the narrowest gap a completed evidence
 * collection leaves. A requested interface that no read source defines is
 * named; otherwise the read files the requirements name (or every read file)
 * are the targets no change recipe of the supported subset covers.
 */
export function evidenceGap(requirements, observations, sources) {
  const read = observations.filter(row => row.complete === true && typeof row.path === 'string');
  if (!read.length) return null;
  const absent = requestedInterfaces(requirements).filter(name => !sources.some(source => source.includes(name)));
  if (absent.length) return { gap: 'RequestedInterfaceAbsent', work: absent.map(name => 'create-interface:' + name) };
  const named = read.filter(row => requirements.some(requirement => String(requirement?.text ?? '').includes(row.path.split('/').at(-1))));
  const targets = [];
  for (const row of named.length ? named : read) if (!targets.includes(row.path)) targets.push(row.path);
  return { gap: 'NoChangeRecipe', work: targets.map(path => 'change-recipe-unavailable:' + path) };
}

/**
 * Work still owed after evidence collection: the change itself (or, when a
 * gap is named, its narrower parts), and every lead left unresolved.
 */
function evidenceRemainingWork(unresolved, gap = null, unbound = null) {
  // A file the solver selected from a citation alone stays unwritten until an obligation names it (issue #1562).
  return ['bind-requirements-to-source', ...(unbound === null ? [] : [`unbound-write:${unbound}`]), ...(gap === null ? ['implement-requested-change'] : gap.work), 'verify-artifact-and-requirements',
    ...unresolved.map(row => `unresolved-evidence:${row.reason}:${row.reference}`)];
}

/** Preserve the original requirement numbers and UTF-8 work-item spans. */
export function evidenceRequirements(task, urls, unresolved) {
  const obligations = obligationText(task);
  const requirements = workItemRequirements(task).map(([text, span]) => ({
    text, span, status: isCitation(obligations, span) ? 'citation' : 'unbound',
  }));
  return urls.length ? attachmentRequirements(requirements, urls, unresolved) : requirements;
}

/** Mirrors `fn add_missing_attachment_outcome`. */
export function missingAttachmentOutcome(requirements) {
  const blockedObligations = requirements.flatMap((row, index) => row.status === 'blocked_missing_evidence'
    ? [{ requirement: index + 1, text: row.text, span: row.span, missingEvidence: row.missingEvidence }] : []);
  return blockedObligations.length ? { terminalState: 'blocked_missing_evidence', blockedObligations } : {};
}

/**
 * `unbound` is the file a recipe would have written although no obligation of
 * the work item names it (issue #1562); the record and its report name it.
 */
export function planWorkItemEvidence(task, messages, tools, workItem = null, unbound = null) {
  const named = workItemEvidencePaths(task).length > 0;
  const references = named ? workItemReferences(task, workItem) : [];
  const leads = workItemLeads(task, workItem);
  // Identifiers are searched only when the work item names no file: a named file is the narrower evidence.
  const symbols = references.length ? [] : workItemSymbols(task);
  // A work item with neither a file nor a lead is left to the general planner.
  if (!named && !leads.attachments.length && !leads.documents.length && !leads.related.length && !symbols.length) return null;
  const progress = Progress.scan(messages),
    roots = workspaceRoots(clientWorkingDirectory(messages), hostRoot()),
    observations = [],
    unresolved = [],
    terms = [],
    sources = [];
  const attachments = collectWorkItemAttachments(task, workItem, leads.attachments, progress, tools);
  if (attachments.step !== null) return attachments.step;
  observations.push(...attachments.observations);
  unresolved.push(...attachments.unresolved);
  const requirements = evidenceRequirements(task, leads.attachments, attachments.unresolved);
  const finish = (reason, refused = null) => {
    const gap = reason === 'EvidenceCollected' ? evidenceGap(requirements, observations, sources) : null;
    return workItemRecordFinal({
    schema: 'repository-work-item-evidence/v1',
    reason,
    ...(gap === null ? {} : { gap: gap.gap }),
    workItem,
    taskIdentity: sha256Hex(task),
    requirements,
    ...missingAttachmentOutcome(requirements),
    ...(refused === null ? {} : { refused }),
    ...(unbound === null ? {} : { unboundWrite: { path: unbound, reason: 'NamedByNoObligation' } }),
    decomposition: [{
      step: 'collect_repository_evidence',
      status: reason === 'EvidenceCollected' ? 'observed' : 'incomplete'
    }, {
      step: 'bind_requirements_to_source',
      status: 'unverified'
    }, {
      step: 'implement_requested_change',
      status: 'not_executed'
    }, {
      step: 'verify_artifact_and_requirements',
      status: 'not_executed'
    }],
    observations,
    unresolved,
    terms,
    ...(leads.related.length ? { related: leads.related } : {}),
    coverage: 'explicit references; exact path, then file-name search; at most eight files, two linked documents, and 64 related pages; '
      + 'at most eight linked workflow sources; at most four caller-materialized attachments; at most three identifiers when no file is named',
    candidateEdits: [],
    checks: [],
    effects: [],
    remainingWork: evidenceRemainingWork(unresolved, gap, unbound),
    authored: false,
    verified: false
  }, task, FinalDisposition.Gap, 'repository_work_item_evidence_gap');
  };
  const read = toolFor(tools, Capability.Read);
  const readStep = path => planOne(read, jsonText({
    path,
    filePath: path,
    file_path: path
  }));
  const planRead = path => {
    const step = readStep(path);
    return userReadPolicyBlocksPlan(messages, task, step) ? finish('ReadPolicyRefused', refusal(requirements, path)) : step;
  };
  const observe = (reference, path, attempt, resolvedBy) => {
    const observed = attempt.source_read;
    const failed = readOutcome(attempt) === 'failed';
    const complete = !failed && observed.complete && typeof observed.source === 'string' && new TextEncoder().encode(observed.source).length <= 262144;
    const observation = {
      path,
      complete,
      sourceIdentity: complete ? sha256Hex(observed.source) : null,
      excerpt: complete ? Array.from(observed.source).slice(0, 1024).join('') : null
    };
    if (reference.name !== path) observation.reference = reference.name;
    if (resolvedBy !== 'exact') observation.resolvedBy = resolvedBy;
    if (failed) observation.readFailed = true;
    observations.push(observation);
    if (complete) sources.push(observed.source);
    if (complete && (path.endsWith('.toml') || path.endsWith('.json'))) {
      try {
        observation.manifestFacts = observedManifestFacts(path, observed.source);
        observation.factScope = 'literal-declarations-only; executable use remains unverified';
      } catch {
        observation.manifestFacts = [];
        observation.factGap = 'UnsupportedOrInvalidManifest';
      }
    }
    return failed ? 'failed' : complete ? 'complete' : 'incomplete';
  };
  const leaveUnresolved = (reference, reason, extra = {}) => unresolved.push({
    reference: reference.name,
    target: reference.target,
    reason,
    ...extra
  });
  let incomplete = false;
  for (const reference of references) {
    if (reference.external) {
      leaveUnresolved(reference, 'OutsideRepository', { repository: reference.repository });
      continue;
    }
    if (read === null) return finish('MissingReadTool');
    const searches = searchActions(reference, tools);
    const product = productName(reference.target);
    // The exact path is read first unless the name is bare and a name search can find it without a failed read.
    const exactFirst = !product && (reference.target.includes('/') || !searches.some(action => action.capability === Capability.Glob));
    const failed = [];
    if (exactFirst) {
      const attempt = readAttemptFor(progress, reference.target, roots);
      if (attempt === null) return planRead(reference.target);
      const outcome = observe(reference, reference.target, attempt, 'exact');
      if (outcome !== 'failed') {
        incomplete ||= outcome === 'incomplete';
        continue;
      }
      failed.push(reference.target);
    } else if (userReadPolicyBlocksPlan(messages, task, readStep(reference.target))) {
      return finish('ReadPolicyRefused', refusal(requirements, reference.target));
    }
    let matches = null;
    for (const action of searches) {
      const attempt = attemptFor(progress, action);
      if (attempt === null) return planOne(action.tool, action.arguments);
      const found = searchMatches(attempt.detail, reference, roots);
      if (found.length || attempt.succeeded) {
        matches = found;
        break;
      }
    }
    if (matches === null) {
      if (product) terms.push(reference.name);
      else leaveUnresolved(reference, searches.length ? 'SearchFailed' : 'SearchUnavailable');
      continue;
    }
    const candidates = rankedCandidates(matches.filter(path => !failed.some(prior => prior === path || samePath(path, prior, roots))), reference);
    if (!candidates.length) {
      if (product && !matches.length) terms.push(reference.name);
      else leaveUnresolved(reference, matches.length ? 'CandidatesUnreadable' : 'NotFound');
      continue;
    }
    let resolved = false;
    for (const candidate of candidates.slice(0, MAXIMUM_CANDIDATE_READS)) {
      const attempt = readAttemptFor(progress, candidate, roots);
      if (attempt === null) return planRead(candidate);
      const outcome = observe(reference, candidate, attempt, candidates.length === 1 ? 'unique-name-match' : 'ranked-name-match');
      if (outcome !== 'failed') {
        incomplete ||= outcome === 'incomplete';
        resolved = true;
        break;
      }
    }
    if (!resolved) leaveUnresolved(reference, 'CandidatesUnreadable', { candidates: candidates.slice(0, MAXIMUM_CANDIDATE_READS) });
  }
  // Independent page reads can share a turn. Each URL still needs its own receipt.
  const pages = [
    ...leads.documents.map((url, index) => [index < MAXIMUM_DOCUMENTS, url, 'document']),
    ...leads.related.map((url, index) => [index < MAXIMUM_RELATED_PAGES, url, 'related'])
  ];
  const repository = workItemRepository(workItem);
  const pendingFetches = [];
  const workflowSources = new Map();
  for (const [withinBudget, url, kind] of pages) {
    const unresolvedPage = reason => unresolved.push({ reference: url, target: url, kind, reason });
    if (!withinBudget) {
      unresolvedPage('FetchBudgetExceeded');
      continue;
    }
    const run = repositoryWorkflowRun(url, repository);
    const pageAttempt = documentAttemptFor(progress, url);
    const apiAttempt = run === null || pageAttempt !== null ? null : documentAttemptFor(progress, run.apiUrl);
    const apiRecord = workflowRunRecord(run, apiAttempt);
    const useApi = run !== null && pageAttempt === null && (apiAttempt === null || apiRecord !== null);
    const receiptUrl = useApi ? run.apiUrl : url;
    const action = documentAction(receiptUrl, tools);
    if (action === null) {
      unresolvedPage(kind === 'related' ? 'RelatedPageNotRead' : 'FetchUnavailable');
      continue;
    }
    const attempt = useApi ? apiAttempt : pageAttempt;
    if (attempt === null) {
      pendingFetches.push(plannedCall(action.tool, action.arguments));
      if (pendingFetches.length === MAXIMUM_PAGE_FETCHES_PER_TURN) break;
      continue;
    }
    if (!attempt.succeeded || !String(attempt.detail ?? '').trim()) {
      unresolvedPage('FetchFailed');
      continue;
    }
    const text = String(attempt.detail);
    const complete = new TextEncoder().encode(text).length <= 262144;
    incomplete ||= !complete;
    const source = workflowSource(run, apiRecord ?? workflowRunRecord(run, pageAttempt));
    if (source !== null && !workflowSources.has(source.path)) workflowSources.set(source.path, url);
    observations.push({
      url,
      kind,
      authority: 'evidence-only',
      complete,
      sourceIdentity: sha256Hex(text),
      excerpt: Array.from(text).slice(0, 1024).join(''),
      ...(useApi ? { receiptUrl } : {}),
      ...(source === null ? {} : { workflowSource: source })
    });
  }
  if (pendingFetches.length) return toolCalls(pendingFetches);
  const pendingSourceReads = [];
  for (const [index, [path, url]] of [...workflowSources].entries()) {
    if (observations.some(row => row.path === path)) continue;
    const unresolvedSource = reason => unresolved.push({ reference: url, target: path, kind: 'workflow-source', reason });
    if (index >= MAXIMUM_WORKFLOW_SOURCES || read === null) {
      unresolvedSource(index >= MAXIMUM_WORKFLOW_SOURCES ? 'WorkflowSourceBudgetExceeded' : 'MissingReadTool');
      continue;
    }
    const attempt = readAttemptFor(progress, path, roots);
    if (attempt === null) {
      const step = planRead(path);
      if (step.kind !== 'tool_calls') return step;
      pendingSourceReads.push(...step.calls);
      if (pendingSourceReads.length === MAXIMUM_PAGE_FETCHES_PER_TURN) break;
      continue;
    }
    const outcome = observe({ name: url }, path, attempt, 'linked-workflow-run');
    if (outcome === 'failed') unresolvedSource('CandidatesUnreadable');
    else incomplete ||= outcome === 'incomplete';
  }
  if (pendingSourceReads.length) return toolCalls(pendingSourceReads);
  if (references.length) {
    if (unresolved.length) return finish('UnresolvedReferences');
    return finish(incomplete ? 'IncompleteSourceObservation' : 'EvidenceCollected');
  }
  // Identifiers in backticks are searched; the best-ranked file naming one is read.
  if (symbols.length && read === null) return finish('MissingReadTool');
  for (const symbol of symbols) {
    const actions = symbolActions(symbol, tools);
    let matches = null;
    for (const action of actions) {
      const attempt = symbolAttemptFor(progress, action);
      if (attempt === null) return planOne(action.tool, action.arguments);
      const found = symbolMatches(attempt.detail, roots);
      if (found.length || attempt.succeeded) {
        matches = found;
        break;
      }
    }
    if (matches === null || !matches.length) {
      unresolved.push({ reference: symbol, target: symbol, kind: 'symbol', reason: matches === null ? (actions.length ? 'SearchFailed' : 'SearchUnavailable') : 'SymbolNotFound' });
      continue;
    }
    const candidate = matches[0];
    const attempt = readAttemptFor(progress, candidate, roots);
    if (attempt === null) return planRead(candidate);
    const outcome = observe({ name: symbol }, candidate, attempt, 'symbol-search');
    observations.at(-1).symbol = symbol;
    if (outcome === 'failed') unresolved.push({ reference: symbol, target: candidate, kind: 'symbol', reason: 'CandidatesUnreadable' });
    else incomplete ||= outcome === 'incomplete';
  }
  return finish(leadReason(leads, symbols, unresolved, incomplete));
}
