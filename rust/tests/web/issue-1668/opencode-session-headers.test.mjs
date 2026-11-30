// Issue #1668: OpenCode 1.18 sends a custom provider (any provider id that does
// not start with "opencode") its session only as `x-session-affinity` and
// `X-Session-Id`. The server knew neither, so OpenCode's dialogs were keyed by
// a content hash, the report exported the harness session `ses_…`, and
// `formal-ai context learn --session latest` found no exchanges (the OpenCode
// report TUI E2E). Twin of `opencode_affinity_headers_declare_the_session` in
// rust/tests/unit/agentic-coding/issue_1668_session_capture.rs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { currentDialogId, withDialogScope } from '../../../../js/server/dialog-log.mjs';

const REQUEST = { path: '/v1/chat/completions', body: '{"model":"formal-ai","messages":[]}' };
const declared = (headers) => withDialogScope(headers, () => currentDialogId(), REQUEST);

describe('issue #1668 OpenCode session headers', () => {
  it('an OpenCode session in x-session-affinity or X-Session-Id is the dialog id', () => {
    assert.equal(declared([['x-session-affinity', 'ses_dd32c6f92ffeP7gJRKub6W19SI']]), 'ses_dd32c6f92ffeP7gJRKub6W19SI');
    assert.equal(declared([['X-Session-Id', 'ses_dd32c6f92ffeP7gJRKub6W19SI']]), 'ses_dd32c6f92ffeP7gJRKub6W19SI');
  });

  it('another client\'s affinity token stays undeclared, and explicit headers win', () => {
    assert.equal(declared([['x-session-affinity', 'pool-7']]), null);
    assert.equal(declared([['X-Session-Id', 'upstream-proxy-1']]), null);
    assert.equal(declared([['x-session-affinity', 'ses_affinity'], ['x-opencode-session-id', 'ses_explicit']]), 'ses_explicit');
  });
});
