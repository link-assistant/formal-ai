// The read-then-author synthesis capability (architect note 2026-12-12,
// direction 2): once a request's named local sources are observed, the next
// planned step is the deliverable write, with its content derived from the
// observed sources — not a re-read or a content echo.
//
// The requirement derivation is the seeded requirement-extraction capability
// (R1188-U20). The route is selected by the request's own words, so it serves
// any source-anchored authoring task whose artifact is a requirements list.

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { WorkerHost } from '../../../../js/server/worker-host.mjs';
import { installNodeHost } from '../../../../js/agentic/node-host.mjs';
import {
  synthesisSources, isRequirementsDeliverable, deriveRequirements, renderRequirements,
  planSourceSynthesisStep,
} from '../../../../js/agentic/source_synthesis.mjs';
import { sourceReadObservation } from '../../../../js/agentic/tool_result.mjs';

before(async () => {
  await installNodeHost(new WorkerHost());
});

/** Two sources that each state requirements, sharing one, so dedup is observable. */
const SOURCE_A = [
  '## Context',
  'The page must load in under a second. Add a progress bar to the upload form.',
  '',
  '## Acceptance criteria',
  '- The upload resumes after a reload',
].join('\n');
const SOURCE_B = [
  'Add a progress bar to the upload form. The report must export as CSV.',
  '',
  '## Notes',
  '- The upload resumes after a reload',
].join('\n');

const TASK = 'Read alpha.txt and beta.md, then write requirements/list.md listing the requirements those files describe as bullets.';
const TOOLS = ['read', 'write', 'websearch'];
const OBLIGATION = { target: 'requirements/list.md', residual: 'Read alpha.txt and beta.md,.' };

/** Build a transcript where both named sources have been read successfully. */
function observedMessages() {
  return [
    { role: 'user', content: TASK },
    {
      role: 'assistant', content: '', tool_calls: [
        { id: 'c0', type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: 'alpha.txt' }) } },
        { id: 'c1', type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: 'beta.md' }) } },
      ],
    },
    { role: 'tool', tool_call_id: 'c0', name: 'read', content: SOURCE_A },
    { role: 'tool', tool_call_id: 'c1', name: 'read', content: SOURCE_B },
  ];
}

describe('synthesisSources', () => {
  it('names the files a read residual reads, in order', () => {
    assert.deepEqual(synthesisSources('Read alpha.txt and beta.md,.'), ['alpha.txt', 'beta.md']);
    assert.deepEqual(synthesisSources('Read alpha.txt,.'), ['alpha.txt']);
  });

  it('names no sources when the residual reads nothing', () => {
    assert.deepEqual(synthesisSources('summarize the findings,.'), []);
    assert.deepEqual(synthesisSources(''), []);
  });
});

describe('isRequirementsDeliverable', () => {
  it('is selected by the request calling its artifact requirements', () => {
    assert.equal(isRequirementsDeliverable('write a file listing the requirements'), true);
    assert.equal(isRequirementsDeliverable('list the requirement from the issue'), true);
  });

  it('is not selected for other artifacts', () => {
    assert.equal(isRequirementsDeliverable('write a summary of the findings'), false);
    assert.equal(isRequirementsDeliverable('create notes.txt with the plan'), false);
  });
});

describe('deriveRequirements', () => {
  it('lists each stated requirement once, in source order', () => {
    const requirements = deriveRequirements([SOURCE_A, SOURCE_B]);
    assert.deepEqual(requirements, [
      'The page must load in under a second.',
      'Add a progress bar to the upload form.',
      'The upload resumes after a reload',
      'The report must export as CSV.',
    ]);
  });

  it('returns nothing when no source states a requirement', () => {
    assert.deepEqual(deriveRequirements(['The cache was added last year. It works well.']), []);
  });
});

describe('renderRequirements', () => {
  it('renders one bullet per requirement, in order', () => {
    assert.equal(renderRequirements(['A must.', 'B must.']), '- A must.\n- B must.\n');
  });
});

describe('planSourceSynthesisStep', () => {
  it('plans the deliverable write once every named source is observed', () => {
    const plan = planSourceSynthesisStep(TASK, OBLIGATION, observedMessages(), TOOLS);
    assert.equal(plan?.kind, 'tool_calls');
    assert.equal(plan.calls.length, 1);
    const call = plan.calls[0];
    assert.equal(call.tool, 'write');
    const args = JSON.parse(call.arguments);
    assert.equal(args.filePath ?? args.path, 'requirements/list.md');
    assert.equal(args.content, renderRequirements(deriveRequirements([SOURCE_A, SOURCE_B])));
  });

  it('waits while a named source is not yet observed', () => {
    const partial = [
      { role: 'user', content: TASK },
      {
        role: 'assistant', content: '', tool_calls: [
          { id: 'c0', type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: 'alpha.txt' }) } },
        ],
      },
      { role: 'tool', tool_call_id: 'c0', name: 'read', content: SOURCE_A },
    ];
    assert.equal(planSourceSynthesisStep(TASK, OBLIGATION, partial, TOOLS), null);
  });

  it('does not claim a deliverable whose request carries no requirement language', () => {
    const summaryTask = 'Read alpha.txt and beta.md, then write notes/list.md summarizing the findings as bullets.';
    const summaryObligation = { target: 'notes/list.md', residual: 'Read alpha.txt and beta.md,.' };
    assert.equal(planSourceSynthesisStep(summaryTask, summaryObligation, observedMessages(), TOOLS), null);
  });

  it('does not claim when no write tool is available', () => {
    assert.equal(planSourceSynthesisStep(TASK, OBLIGATION, observedMessages(), ['read', 'websearch']), null);
  });

  it('does not claim when the residual names no sources', () => {
    const noSources = { target: 'requirements/list.md', residual: 'summarize the findings,.' };
    assert.equal(planSourceSynthesisStep(TASK, noSources, observedMessages(), TOOLS), null);
  });
});

describe('read-tool line frame decoding', () => {
  /** The OpenCode read tool renders `Read file <path>, lines a-b` then `n: line`. */
  function frameRead(path, source) {
    const lines = source.split('\n');
    return `Read file ${path}, lines 1-${lines.length}\n`
      + lines.map((line, index) => `${index + 1}: ${line}`).join('\n');
  }

  it('decodes the frame to clean source bytes, never a typed raw value', () => {
    const framed = 'Read file alpha.txt, lines 1-3\n1: The page must load.\n2: \n3: Add a bar.';
    const observation = sourceReadObservation(framed, false, null, 'alpha.txt');
    assert.equal(observation.source, 'The page must load.\n\nAdd a bar.');
    assert.equal(observation.error, null);
    assert.equal(observation.complete, false);
  });

  it('derives clean requirements when sources arrive framed, not the numbered prefixes', () => {
    const messages = [
      { role: 'user', content: TASK },
      {
        role: 'assistant', content: '', tool_calls: [
          { id: 'c0', type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: 'alpha.txt' }) } },
          { id: 'c1', type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: 'beta.md' }) } },
        ],
      },
      { role: 'tool', tool_call_id: 'c0', name: 'read', content: frameRead('alpha.txt', SOURCE_A) },
      { role: 'tool', tool_call_id: 'c1', name: 'read', content: frameRead('beta.md', SOURCE_B) },
    ];
    const plan = planSourceSynthesisStep(TASK, OBLIGATION, messages, TOOLS);
    assert.equal(plan?.kind, 'tool_calls');
    const args = JSON.parse(plan.calls[0].arguments);
    assert.equal(args.content, renderRequirements(deriveRequirements([SOURCE_A, SOURCE_B])));
  });
});