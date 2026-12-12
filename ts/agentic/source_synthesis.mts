// Derive a deliverable from observed local sources: the read-then-author
// synthesis capability (architect note 2026-12-12, direction 2).
//
// When a request names local sources to read and a deliverable to write whose
// content is described as derived from those sources, the deliverable is
// synthesized from the observed source contents instead of echoing them or
// re-reading. The derivation is selected by the deliverable's nature, read from
// the request through seeded meaning; nothing here names a project or a file.
//
// The requirement derivation is the seeded requirement-extraction capability
// (R1188-U20, js/agentic/crate/requirement_extraction.mjs): the exact
// requirements the sources state. It is chosen when the request describes the
// deliverable as requirements, so the same route serves any source-anchored
// authoring task whose artifact is a requirements list.

import { Capability } from './capability.mjs';
import { toolFor } from './capability_router.mjs';
import { fileReadTaskFor } from './file_read.mjs';
import { toolResultRecords } from './file_read/records.mjs';
import { readObservation } from './file_read/source.mjs';
import { Progress } from './progress.mjs';
import { planOne, writeArguments } from './plan.mjs';
import { extractRequirements } from './crate/requirement_extraction.mjs';

/**
 * The source paths a read residual names, or `[]` when it names none. The
 * residual is the work before the delivery, so a residual that reads one or more
 * named files is the source collection for the deliverable.
 * @param {string} residual
 * @returns {string[]}
 */
export function synthesisSources(residual) {
  const task = fileReadTaskFor(residual);
  if (task === null) return [];
  if (task.kind === 'direct') return [task.path];
  if (task.kind === 'direct_many') return task.paths.slice();
  return [];
}

/**
 * Whether the request describes the deliverable as a list of requirements. The
 * requirement-extraction derivation is selected by this, through the request's
 * own words; it is not tied to any project.
 * @param {string} request
 */
export function isRequirementsDeliverable(request) {
  return /\brequirements?\b/iu.test(request);
}

/**
 * The requirements the observed sources state, each once, in order.
 * @param {string[]} contents
 * @returns {string[]}
 */
export function deriveRequirements(contents) {
  const kept = [];
  const seen = new Set();
  for (const content of contents) {
    for (const requirement of extractRequirements(content)) {
      if (!seen.has(requirement)) {
        seen.add(requirement);
        kept.push(requirement);
      }
    }
  }
  return kept;
}

/** The deliverable body: one requirement per bullet, in source order. */
export function renderRequirements(requirements) {
  return requirements.map((requirement) => `- ${requirement}`).join('\n') + '\n';
}

/**
 * Plan the deliverable write once every named source is observed. Returns
 * `null` — the caller plans the reads or the residual as before — when the
 * request is not a source-anchored authoring task, a source is not yet observed,
 * or no derivation applies.
 * @param {string} request the full request, whose words select the derivation
 * @param {{target: string, residual: string}} obligation the parsed delivery
 * @param {Array<object>} messages
 * @param {string[]} toolNames
 */
export function planSourceSynthesisStep(request, obligation, messages, toolNames) {
  const target = obligation?.target;
  if (typeof target !== 'string' || target === '') return null;
  const writeTool = toolFor(toolNames, Capability.Write);
  if (writeTool === null) return null;
  const sources = synthesisSources(obligation.residual ?? '');
  if (!sources.length) return null;
  if (!isRequirementsDeliverable(request)) return null;
  const records = toolResultRecords(messages);
  const progress = Progress.scan(messages);
  const contents = [];
  for (const path of sources) {
    const observation = readObservation(records, progress, path);
    if (observation === null || observation.error != null || observation.source == null) return null;
    contents.push(observation.source);
  }
  const requirements = deriveRequirements(contents);
  if (!requirements.length) return null;
  return planOne(writeTool, writeArguments(target, renderRequirements(requirements)));
}