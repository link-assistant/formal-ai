// Caller-side attachment observations. Native twin: work_item_attachments.rs.
import { shellCommandTool } from './capability_router.mjs';
import { readText } from './host.mjs';
import { agenticMessage } from './messages.mjs';
import { plannedCall, toolCalls, jsonText } from './plan.mjs';
import { qualifiedCommandAttempt } from './progress.mjs';
import { incompleteReceipt, observedPayload } from './tool_result.mjs';
import { sha256Hex } from './crate/source_fetch.mjs';
import { quoteShellWord } from './portable/string_contracts.mjs';

const programPath = 'data/agentic-coding/work-item-attachment-materializer.py';
const publicAttachment = /^https:\/\/(?:github\.com\/user-attachments\/assets\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|user-images\.githubusercontent\.com\/[0-9]+\/[A-Za-z0-9_.-]+)$/u;
const schema = 'formal-ai-work-item-attachment/v1';
const prefix = 'FORMAL_AI_ATTACHMENT_V1 ';
const encoder = new TextEncoder();
const hash = /^[0-9a-f]{64}$/u;
const maximumBytes = 2 * 1024 * 1024;
const maximumText = 4096;
const maximumAttachments = 4;
const reasons = new Set([
  'AttachmentRedirectRefused', 'AttachmentOriginUnsupported', 'AttachmentMediaUnsupported',
  'AttachmentByteLimit', 'AttachmentDownloadFailed', 'AttachmentIncompleteDownload',
  'AttachmentSvgDeclarationRefused', 'AttachmentMediaMismatch', 'AttachmentPixelLimit',
  'AttachmentOcrUnavailable', 'AttachmentNoObservedText', 'AttachmentTextLimit',
  'AttachmentTextInvalid', 'AttachmentDeadlineExceeded',
]);

function parseReceipt(raw, url, requestIdentity) {
  if (typeof raw !== 'string' || raw.length > 32768 || incompleteReceipt(raw)) return null;
  const output = observedPayload(raw)?.trim() ?? '';
  if (!output.startsWith(prefix)) return null;
  let receipt;
  try { receipt = JSON.parse(output.slice(prefix.length)); } catch { return null; }
  if (receipt?.schema !== schema || receipt.url !== url || receipt.requestIdentity !== requestIdentity) return null;
  const { mediaType, byteLength, sourceIdentity, extraction } = receipt;
  const metadata = Number.isSafeInteger(byteLength) && byteLength > 0 && byteLength <= maximumBytes
    && typeof sourceIdentity === 'string' && hash.exec(sourceIdentity)?.[0] === sourceIdentity
    && (mediaType === 'image/png' || mediaType === 'image/svg+xml') ? { mediaType, byteLength, sourceIdentity } : null;
  if (receipt.status === 'unavailable' && reasons.has(receipt.reason) && extraction === undefined) {
    if (metadata === null && [mediaType, byteLength, sourceIdentity].some(value => value !== undefined)) return null;
    return { metadata, reason: receipt.reason };
  }
  if (receipt.status !== 'observed' || metadata === null || typeof extraction?.text !== 'string'
    || !extraction.text.trim() || encoder.encode(extraction.text).length > maximumText
    || /[\u0000-\u0008\u000b-\u001f]/u.test(extraction.text)) return null;
  const method = mediaType === 'image/png' ? 'ocr' : 'svg-text';
  if (extraction.method !== method || extraction.uncertain !== (method === 'ocr')) return null;
  return { metadata, extraction: { method, uncertain: extraction.uncertain, text: extraction.text } };
}

/** Bind each receipt to a cited URL and the exact caller command scoped to this work item. */
export function collectWorkItemAttachments(task, workItem, urls, progress, tools) {
  const observations = [], unresolved = [], calls = [];
  if (!urls.length) return { observations, unresolved, step: null };
  const shell = shellCommandTool(tools);
  let program = null;
  if (shell !== null) {
    try { program = readText(programPath); } catch { /* No caller materializer available. */ }
  }
  for (const [index, url] of urls.entries()) {
    const row = { kind: 'attachment', url, authority: 'evidence-only' };
    let reason;
    if (index >= maximumAttachments) reason = 'AttachmentBudgetExceeded';
    else if (publicAttachment.exec(url)?.[0] !== url) reason = 'AttachmentOriginUnsupported';
    else if (shell === null || typeof program !== 'string' || !program) reason = 'AttachmentContentUnavailable';
    else {
      const identity = sha256Hex(task + '\0' + (workItem ?? '') + '\0' + url);
      const command = 'python3 -c ' + quoteShellWord(program) + ' ' + quoteShellWord(url) + ' ' + quoteShellWord(identity);
      if (progress.runCountFor(command) === 0) {
        calls.push(plannedCall(shell, jsonText({ command })));
        continue;
      }
      const bound = qualifiedCommandAttempt(progress, command, true);
      const receipt = bound?.binding === 'exact' && bound.receiptPresent && bound.succeeded
        ? parseReceipt(bound.detail, url, identity) : null;
      if (receipt?.metadata) {
        observations.push({
          ...row, ...receipt.metadata, complete: receipt.extraction !== undefined,
          ...(receipt.extraction === undefined ? {} : { extraction: receipt.extraction }),
        });
      }
      if (receipt?.extraction) continue;
      reason = receipt?.reason ?? 'AttachmentObservationUnverified';
    }
    unresolved.push({ kind: row.kind, reference: url, target: url, reason });
  }
  // Bash calls from a single turn can run concurrently in clients. Keep one
  // image decoder active at a time even when several attachments are cited.
  return { observations, unresolved, step: calls.length ? toolCalls(calls.slice(0, 1)) : null };
}

const attachmentMention = new RegExp([
  /\b(?:the|this|these|those|above|below)\s+(?:attached|attachments?|screenshots?)\b/u.source,
  /\battached\s+(?:images?|diagrams?|png|svg|screenshots?|files?)\b/u.source,
  /\b(?:document|describe|transcribe)\s+(?:(?:the|this|these)\s+(?:images?|diagrams?|png|svg)|(?:this|these|it|them))\b/u.source,
].join('|'), 'iu');
const attachmentMarkup = /^(?:(?:<img\b[^>]*>|!\[[^\]\n]*\]\([^\n]*?\))\s*)+$/iu;

/** Mirrors `fn bind_requirements`. A general reference to attached material uses the cited set. */
export function attachmentRequirements(requirements, urls, unresolved) {
  return requirements.map(requirement => {
    if (requirement.status === 'citation') return requirement;
    if (attachmentMarkup.test(requirement.text.trim())) return { ...requirement, status: 'citation' };
    const explicit = urls.filter(url => requirement.text.includes(url));
    const dependencies = explicit.length ? explicit : attachmentMention.test(requirement.text) ? urls : [];
    if (!dependencies.length) return requirement;
    const missing = unresolved.filter(row => dependencies.includes(row.reference)).map(row => row.reference);
    return { ...requirement, attachmentDependencies: dependencies,
      ...(missing.length ? { status: 'blocked_missing_evidence', missingEvidence: missing } : {}) };
  });
}

/** A small, explicit documentation contract. Attachment text supplies only quoted data. */
export function attachmentTranscription(requirement, observations) {
  const contract = /^(?:append (?:an? )?transcription of|transcribe)\s+(?:(?:the\s+)?(?:attached\s+)?(?:attachments?|screenshots?|images?|diagrams?|png|svg)|(?:\[[^\]\n]+\]\()?https:\/\/[^\s()]+\)?)\s+(?:to|into|in)\s+`?([A-Za-z0-9_][A-Za-z0-9_./-]*\.md)`?\.?$/iu.exec(requirement.text.trim());
  if (!contract || contract[1].split('/').some(part => !part || part === '.' || part === '..')) return null;
  const sources = requirement.attachmentDependencies.map(url => observations.find(row => row.url === url && row.complete));
  if (sources.some(row => !row)) return null;
  const block = sources.map(({ url, extraction }) => {
    const longest = [...extraction.text.matchAll(/`+/gu)].reduce((length, run) => Math.max(length, run[0].length), 2);
    const fence = '`'.repeat(longest + 1);
    const label = agenticMessage(extraction.uncertain ? 'attachment-ocr-label' : 'attachment-svg-label');
    return label + ' — ' + url + '\n\n' + fence + 'text\n' + extraction.text + '\n' + fence + '\n';
  }).join('\n');
  return { requirement, target: contract[1], block, sources: sources.map(row => row.sourceIdentity) };
}
