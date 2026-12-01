# Issue #1668 · Issue reports, Markdown and how-to answers in every agentic CLI

On November 30, 2026, the maintainer ran Formal AI 0.358.1 through `formal-ai with claude`, `formal-ai with codex` and `formal-ai with opencode`. They asked `Привет`, two how-to questions and a bug report in each client. Claude Code mostly worked. Codex and OpenCode showed:

- percent-encoded wikiHow links;
- literal `##` headings;
- an English "Cannot satisfy output constraint" refusal;
- a raw `formal-ai-log-v1` record with broken JSON after `context learn`;
- an English shell error when `gh` was signed out.

`Как пользоваться OBS для записи видео с экрана компьютера?` gave a `list_dir` capability gap instead of the wikiHow answer. `Составь отчёт об ошибке` gave a document plan, and `Отчёт об ошибке` gave a web-search summary. Only `Отправь отчёт об ошибке` opened the Formal AI report flow. [Issue report](https://github.com/link-assistant/formal-ai/issues/1668)

The issue requires one pull request that also closes the two reports the built-in flow filed during these sessions:

- [#1666](https://github.com/link-assistant/formal-ai/issues/1666): OpenCode, `Привет` and `Как какать?`. It shows the brevity refusal, a reproduction that tells the dialog three times, and the raw learn output.
- [#1667](https://github.com/link-assistant/formal-ai/issues/1667): Claude Code, `Привет` and `Отчёт об ошибке`. It shows the OBS gap, the document plan and the broken learn output.

All raw material is stored next to this file:

- [`raw/issue-1666.json`](raw/issue-1666.json), [`raw/issue-1667.json`](raw/issue-1667.json), [`raw/issue-1668.json`](raw/issue-1668.json): the issues and comments as returned by `gh issue view --json`.
- `raw/gist-*/`: the harness and server context exports linked from #1666 and #1667. Exports over the 1500-line Links Notation limit are stored as `.gz` (941b01c01).
- [`screenshots/`](screenshots/): the 12 screenshots of #1668. `shot-01.png` is the newest (labelled 7:28:19 PM) and `shot-12.png` the oldest (7:16:11 PM).

## Timeline

| Date (UTC) | Event |
| --- | --- |
| 2026-11-29 | [#1654](https://github.com/link-assistant/formal-ai/issues/1654) asks for real wikiHow answers and a localized report flow in all three clients. Its case study is [`../issue-1654/README.md`](../issue-1654/README.md). |
| 2026-11-30 16:15 | [#1666](https://github.com/link-assistant/formal-ai/issues/1666) is filed from OpenCode by the built-in report flow (0.358.1, 33 records). |
| 2026-11-30 16:27 | [#1667](https://github.com/link-assistant/formal-ai/issues/1667) is filed from Claude Code (147 records). |
| 2026-11-30 16:32 | #1668 is filed with 12 screenshots from Claude Code, Codex v0.166.0 and OpenCode. |
| 2026-11-30 16:57 | Draft [PR #1672](https://github.com/link-assistant/formal-ai/pull/1672) opens. A Hive Mind attempt to have Formal AI fix the issue itself ended `serving-identity-unverified` ([comment](https://github.com/link-assistant/formal-ai/issues/1668)). |
| 17:09 to 18:20 | Brevity limits, readable links, report phrases, the OBS route (56c884484, 3ae0793cd, e8fb830fe, 33a5987f7). |
| 19:05 | Gate fixes: governed fixtures unchanged, seed, notation and worker budgets (0c90a7db8). |
| 19:36 to 19:54 | #1666: dreaming queue for reported conversations, one-sentence learn confirmation, a reproduction that tells each turn once (a3b383db5, 364abe2d3). |
| 20:20 to 20:42 | Citations rendered at the source, session capture by default, Codex headings, the signed-out `gh` form, plain-text CLI errors (bf808877e, 2b745a4d7, b4d24ce6b). |
| 20:58 to 22:40 | Formal AI sub-agent batch: 11 initially failing coding tasks fixed (a56f740d8 to d581fa3a4). |
| 22:45 to 23:08 | One heading rule for every plain-text answer; the question intro said once per turn; a localized question header; Spanish report phrases (5f638ed70 to 4d12b5749). |
| 23:10 to 23:55 | CI follow-ups: the en-ru round-trip ratchet (no duplicated `функцией` lexeme, eafecf54c), a quoted payload that starts with `function` stays literal (9938caeba), OpenCode's affinity headers key the session log (a5150950e), and the native checks expect the readable citation (24e013380). |
| 2026-11-30 | Upstream: [openai/codex#64806](https://github.com/openai/codex/issues/64806) (multi-select questions) and [openai/codex#64825](https://github.com/openai/codex/issues/64825) (heading markers). |

## Screenshots

| Shot | Client | Defect seen | Root cause | Fix |
| --- | --- | --- | --- | --- |
| 01, 02 | Claude Code | After the report, a raw `formal-ai-log-v1` record with `web_search%3Afailed`. Then "Некоторые действия отчёта не выполнены." followed by a JSON tail `"awaiting_human_review": false, "promoted": false }`. The question chip says "Report" in a Russian dialog. | `formal-ai context learn` printed its machine record and terminal diagnostics. The report reply took any non-empty stderr for a failed step, even though learning had succeeded. The question `header` was a fixed English string. | `context learn` queues the dialog for dreaming and prints one localized sentence; `--format json` keeps the record for scripts. Diagnostics stay off unless `--verbose` is given (a3b383db5). The header is the localized response `agentic-report-question-header` (b3d62b604). |
| 03 | Claude Code | `Отчёт об ошибке` gave a web-search summary of bug trackers. | The bare noun phrase did not match the report rule; the rule needed a verb. | A data-owned `report_document` role is matched before the verb/subject rule, in en, ru, hi, zh and es (e8fb830fe; Spanish detection in b3d62b604). |
| 04 | Claude Code | Percent-encoded link; OBS how-to gave "This request routes to the `list_dir` capability…"; `Составь отчёт об ошибке` gave a document plan. | Citations printed the stored URL. "экрана компьютера" read the computer as a directory to list. "Составь" + "отчёт" read as "compose a document". | Readable links (3ae0793cd, bf808877e). A container noun or machine-wide scope inside a how-to question stays in the procedure lane (33a5987f7). The report-document role (e8fb830fe). |
| 05, 06 | Claude Code | Percent-encoded wikiHow link and a CC URL with a trailing slash. | As above. | As above. |
| 07 | Codex | Literal `###`; percent-encoded link; "Задам пару коротких вопросов…" repeated before every question round; single-choice question; signed-out `gh` printed English stderr with a literal `\n`. | Codex keeps heading markers (see below). The intro narration ran on every planning step, and Codex asks one question per round. Codex has no multi-select. `main` returned an error whose `Debug` output was quoted and escaped, and the reply echoed it. | Headings become bold lines for Codex (2b745a4d7, 5f638ed70). The intro is said once per user turn (4053c1747). Multi-select is requested upstream; the single-choice fallback stays. A signed-out `gh` gets a prefilled GitHub form, and `CliError` prints its `Display` text (b4d24ce6b). |
| 08, 09 | Codex | Literal `##`/`###` headings and percent-encoded links. | As above. | As above. |
| 10, 11 | OpenCode | Raw Links Notation and JSON learn output; "не выполнены" while the record says `learned: true`. | As in shot 01. | As in shot 01 (a3b383db5, 364abe2d3). |
| 12 | OpenCode | `Cannot satisfy output constraint (You MUST answer concisely with fewer than 4 lines…)` in English instead of the steps. | The client's "fewer than 4 lines … unless user asks for detail" was applied to a how-to answer, which asks for detail by nature. | Detail-seeking answers (how-to, guides) satisfy the "unless user asks for detail" exception. The constraint check is narrated in the trace, not the answer (56c884484). |

### What is by design in shot 03

- The `posterior=… source_tier=…` provenance lines and the italic quote under each claim are deliberate output of the ranked-provenance answer. Tests pin them: `issue_1173_fallback_executes_search.rs`, `source_provenance.rs`, `docs_requirements/multi_source_search_fusion.rs` and the e2e `ranked-provenance-answers.spec.js`. The answer no longer appears for `Отчёт об ошибке`, which now opens the report flow.
- The glued words "tracВ", "Trackер" and "BugzillaКаждая" are in the scraped page text itself. `visible_text` already inserts a space at every tag boundary.
- "Answered Claude's questions:" and OpenCode's "# Questions" title are drawn by the clients, not sent by Formal AI.

## Requirements, root causes and solutions

| # | Requirement | Root cause found | Solution | Verification |
| --- | --- | --- | --- | --- |
| R1 | Print human-readable links: `https://ru.wikihow.com/хорошо-покакать`, not `%D1%85…` | Citations and reasoning traces printed the URL as stored. | `readable_url` decodes only complete non-ASCII UTF-8 escapes (`TextDecoder` with `fatal: true` in JS, `str::from_utf8` in Rust). ASCII escapes such as `%20` and `%2F` stay encoded, so the link still parses. Code spans, fences and preserved bodies are untouched. One rule with two twins: `js/agentic/crate/readable_url.mjs` serves the server and the browser worker, and `rust/src/protocol/readable_url.rs` serves the Rust citations, guides and traces (3ae0793cd, bf808877e). | `rust/tests/web/issue-1668/readable-links.test.mjs`, `rust/tests/unit/agentic-coding/issue_1668_readable_url.rs` |
| R2 | `https://creativecommons.org/licenses/by-nc-sa/3.0` without the slash | The licence table stored the slash form. | Creative Commons deed URLs drop the trailing slash (3ae0793cd). The slash-free URL answers `301` to the slash form, so it still resolves. | same tests |
| R3 | The OBS how-to gets the wikiHow answer | "экрана компьютера" made `object_type` see a container scope, so the route became `list_dir`. That needs `shell`, so the request ended in a capability gap with an English message. | A bare container noun or a machine-wide scope ("on my computer") inside a how-to question keeps the procedure lane. Hindi and Chinese mid-clause "how" counts as procedural. Capability gaps speak the prompt's language. The guide heading keeps the prompt's casing ("OBS") (33a5987f7, 0c90a7db8, bf808877e). | `rust/tests/web/issue-1668/how-to-routing.test.mjs`, `rust/tests/unit/capability-routing/issue_1668_procedure_scope.rs`, [probe](../../../experiments/issue-1668/open-broadcaster-route-probe.mjs) |
| R4 | "Составь / Отправь отчёт об ошибке" and "Отчёт об ошибке" mean a Formal AI report, in en, ru, hi, zh, es | Only verb + subject phrases matched. "Составь" read as "compose a document", and the bare noun went to web search. Identifiers like `cli_report_form.rs` normalized to the word "report" (8d0adf1b0). A bare "Create" left after a path was cut read as a report verb (d581fa3a4). Spanish prompts were detected as English (b3d62b604). | The `report_document` role, prose-only intent words, the whole-prompt bare-verb rule, and Spanish markers (`reporta`, `informe`, `envía`, `redacta`, …) (e8fb830fe, 8d0adf1b0, d581fa3a4, b3d62b604). | `rust/tests/web/issue-1668/report-intent.test.mjs` |
| R5 | Codex multi-select: request it upstream, keep the single-choice fallback | `request_user_input` is single-choice, and the TUI drops MCP multi-select fields. | [openai/codex#64806](https://github.com/openai/codex/issues/64806) is filed with a reproduction, our workaround and a suggested fix. The #1654 single-choice fallback stays. | `rust/tests/web/issue-1654/report-flow.test.mjs` |
| R6 | Headings work in every client, with a plain-text fallback | Codex parses headings but draws `"#".repeat(level) + " "` before the title ([`markdown_render.rs#L954`](https://github.com/openai/codex/blob/246e5bae5a370ab2ef7e379c2074ccd9f72817dc/codex-rs/tui/src/markdown_render.rs#L954)). | Clients listed in `literalHeadingClients` get `**Title**` lines. Plain-text answers flatten headings with the same fence-aware rule, so Rust and JS share one rule (2b745a4d7, 5f638ed70). Reported upstream as [openai/codex#64825](https://github.com/openai/codex/issues/64825). | `rust/tests/web/issue-1668/markdown-headings.test.mjs`, `rust/tests/unit/agentic-coding/issue_1668_markdown_headings.rs` |
| R7 | Claude, Codex and OpenCode UX: no errors, warnings, false positives or false negatives | See the screenshot table. Also: the intro repeated per Codex question round; the English "Report" chip; the brevity refusal; English `gh` stderr with a literal `\n`. | 56c884484, 4053c1747, b3d62b604, b4d24ce6b. Claude Code's `{"title": …}` session-naming request is answered in its JSON shape instead of being refused (33a5987f7). | `client-detail-limit.test.mjs`, `question-rounds.test.mjs`, `report-signed-out.test.mjs` in `rust/tests/web/issue-1668/`, `rust/tests/unit/protocol/issue_1668_question_rounds.rs`, `rust/tests/unit/agentic-coding/issue_1668_report_signed_out.rs` |
| R8 | Self-learning is queued for dreaming; no broken JSON for the user | `context learn` printed its record. Diagnostics went to the terminal, and the report reply read any stderr as a failure. | `formal-ai context learn` and `POST /v1/conversations/{id}/learn` append the reported dialog to a lossless dreaming queue beside the memory log. The idle dreaming thread (Rust and JS) drains it into a reviewable `reported_conversation` record and yields to foreground requests. The CLI prints one localized sentence (a3b383db5). | `rust/tests/web/issue-1668/reported-learning.test.mjs`, `rust/tests/unit/agentic-coding/issue_1668_reported_learning.rs` |
| R9 | #1666: the reproduction tells each turn once | Replayed assistant turns echo `reasoning_content`, so the exact overlap failed. The OpenCode title request carries its own system prompt and broke the suffix overlap. The harness and the server stored the same turns in different shapes. | Turns compare by signature; requests are threaded by system prompt; side threads are skipped. A server transcript that covers every harness user turn stands in for it (364abe2d3). | `rust/tests/web/issue-1668/conversation-threads.test.mjs`, `rust/tests/unit/agentic-coding/issue_1666_reproduction.rs`, `rust/tests/integration/issue_1666_report_reproduction.rs` |
| R10 | Deduplicate the agentic output code; best practices codebase-wide | Readable links, heading flattening and CLI error text each had per-path copies, or none in some paths. | One readable-URL rule: the agentic crate module (the server re-exports it, the browser worker embeds it) and its Rust twin, used by the guide citations, the request exit and the reasoning traces. One fence-aware heading rule. `main` returns `CliError`, whose `Debug` prints the `Display` text, so every CLI error reads as plain text. All new prose is data-owned in seeds (`multilingual-responses*.lino`, `agentic-messages.lino`), and `check-js-literals` keeps `js/agentic` at zero prose literals. | `node scripts/check-js-literals.mjs`, `node scripts/translate-js-rust.mjs --verify` |
| R11 | Continue the #1654 vision | — | wikiHow first for every how-to, now also for the OBS prompt. The report flow speaks the dialog language, including the question header and the signed-out path. | R3, R4, R7 |
| R12 | Extensive per-session logs by default | The server kept only metadata for agentic sessions (#1592). | Every request that declares an agentic CLI session (dialog id, OpenCode or Grok session header, Claude transcript id, Codex thread) is captured into `dialog-logs` beside the shared memory by default. Plain API requests stay metadata-only. `/health` reports `logs.session_capture` (bf808877e). OpenCode 1.18 sends a custom provider only `x-session-affinity` and `X-Session-Id` (upstream `packages/opencode/src/session/llm/request.ts`), always both with the same value, so that matching pair now declares the session too (a5150950e; either generic header alone does not count). Before that, the OpenCode report flow recorded no server transcript, and the report TUI E2E, which also fails on `main`, found no `context learn --session` command. | `rust/tests/unit/agentic-coding/issue_1668_session_capture.rs`, `rust/tests/web/issue-1668/opencode-session-headers.test.mjs`, `rust/tests/web/issue-1592-server-retention.test.mjs` |
| R13 | Formal AI JS as a sub-agent: at least 10 initially failing small coding tasks become solvable | See below. | 11 initially failing tasks now pass, plus G134. | `rust/tests/web/issue-1668/sub-agent-tasks.test.mjs`, `node experiments/formal_ai_subagent/issue-1668-tasks.mjs` |
| R14 | Case study, upstream reports, debug output | — | This file. Two Codex issues filed. The constraint checks and report steps are narrated in the reasoning trace. `--verbose` restores terminal diagnostics. | — |

## Formal AI as a sub-agent

[`experiments/formal_ai_subagent/issue-1668-tasks.mjs`](../../../experiments/formal_ai_subagent/issue-1668-tasks.mjs) gives the JS Formal AI 23 small coding tasks in a sandbox, through the dogfood driver `experiments/js_dogfood/drive.mjs`. The sandbox holds a copy of the `cli_report_form.rs` written for R7. Each task checks the file system or the answer, not just the exit code. A run on the final commit passes all 23.

| Task | Prompt | First run | Fixed by |
| --- | --- | --- | --- |
| value-of-constant | Read cli_report_form.rs and tell me the value of URL_SAFETY_MARGIN. | answered with the whole file | a56f740d8 |
| value-question | What is the value of GITHUB_URL_LIMIT in cli_report_form.rs? | opened the report flow | 8d0adf1b0 |
| run-test | Run node --test probe.test.mjs and tell me whether it passes. | ran the whole sentence | b28f67562 |
| replace-all-identifier | Replace every occurrence of CODE_FENCE with MARKDOWN_FENCE in cli_report_form.rs. | kept "of", failed on several matches | a7108e66c |
| show-function | Show the function url_fits from cli_report_form.rs. | planned a program | 013ce2a6d |
| list-functions | List the functions defined in cli_report_form.rs. | web search | 013ce2a6d |
| count-occurrences | How many times does form_url appear in cli_report_form.rs? | no answer | 013ce2a6d |
| add-doc-comment | … add the comment '/// Whether a URL fits GitHub's limit.' above the line 'fn url_fits…' | "above" unknown | 013ce2a6d |
| list-files | List the files in this folder. | "The command failed: cli_error.rs" | 1b1dbc77d |
| grep-folder | Which files in this folder mention gh_signed_in? | listed the directory | 1b1dbc77d |
| related-files | Which files are related to gh_signed_in? | listed the directory | 1b1dbc77d |
| create-module | Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b. | `IndependentVerificationRequired` | ff9e70d64 |

The other 11 tasks passed from the start: first-line, line-slice, find-usages, replace-literal, create-file, append-gap, count-lines, insert-after-line, rename-function, set-value and delete-line. They guard against regressions.

Two gaps are recorded in [`experiments/formal_ai_subagent/gaps.md`](../../../experiments/formal_ai_subagent/gaps.md):

- **G134 (fixed, be336289a).** `Create a file sum.mjs with a function sum that returns the sum of a and b.` wrote the sentence itself into `sum.mjs` and reported success. A content lead whose first word is a seeded `coding_request_object` now describes code still to be written.
- **G133 (fixed, ff9e70d64).** `Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.` wrote nothing: the closed arithmetic declaration only knew the module named last. It now also owns the module named first, after a declared file noun and the language name, so the planner reads `sum.mjs`, writes `export function sum(a, b) { return a + b; }` and runs `node --check sum.mjs`. The acceptance check treats any seeded suffix of the requested language (`.mjs` for JavaScript) as the program file. Requests with unconsumed scope (`Deploy it.`, `Do not write.`, another language) still write nothing.

## Online research and existing components

- **Readable URLs.** The [WHATWG URL Standard](https://url.spec.whatwg.org) serializes non-ASCII path code points percent-encoded. A [whatwg/url discussion](https://lists.w3.org/Archives/Public/public-webapps-github/2018Jan/0755.html) proposes decoding only the bytes above 0x7F for display, which is the rule used here. JavaScript `decodeURI` was not used because it decodes `%20` and other ASCII escapes. The Rust crates [`percent-encoding`](https://docs.rs/percent-encoding) and `url` were considered. A small decoder in each twin avoids a new dependency. The readable wikiHow URL answers HTTP 200.
- **Creative Commons.** `https://creativecommons.org/licenses/by-nc-sa/3.0` redirects (`301`) to the slash form.
- **Codex rendering.** The Codex TUI renders Markdown with `pulldown-cmark` and keeps the heading markers as a styled prefix (`markdown_render.rs`, see R6). No public report of this existed before openai/codex#64825; the only related issue is [openai/codex#11329](https://github.com/openai/codex/issues/11329) (Markdown for plan responses). `request_user_input` and MCP elicitation are single-choice (openai/codex#64806). Background: [Codex CLI terminal rendering pipeline](https://codex.danielvaughan.com/2026/07/26/codex-cli-v0145-terminal-rendering-pipeline-incremental-markdown-inline-visualization-performance/).
- **GitHub prefilled issues.** `https://github.com/<owner>/<repo>/issues/new?title=…&body=…` prefills the form. The signed-out path cuts the URL to the 8192-character limit and closes an open code fence.

## Upstream reports

- [openai/codex#64806](https://github.com/openai/codex/issues/64806): multi-select questions for `request_user_input` and MCP elicitation. Includes a reproduction, the workaround (single-choice or numbered questions) and a suggested fix (`multiSelect` and a checkbox field).
- [openai/codex#64825](https://github.com/openai/codex/issues/64825): an option to render headings without the literal `#` markers. Includes a reproduction, the workaround (bold lines for Codex) and a suggested fix in `start_heading`.

## Remaining findings

- **A path glued to Chinese text on both sides.** In `在notes.txt中写一句问候` the whitespace token `在notes.txt中写一句问候` is not a path, because its "extension" `txt中写一句问候` is longer than five characters. The request routes to web search. `把你好写入notes.txt` (glued on one side) and `在 notes.txt 中写一句问候` route to `write_file`. A fix means splitting Latin runs out of CJK tokens in the shared tokenizer (`capability_routing` `is_path`, `path_token_count`, `first_path` in JS and Rust), so it is left for a separate change.
- **Rust is verified by CI only.** The Rust crate does not build within the memory of the development machine. Rust changes were checked with `rustfmt --edition 2024 --check` and are compiled and tested by the pull request's CI. The browser WASM worker was rebuilt with rustc 1.100.0.

## How to reproduce and verify

```bash
for test in rust/tests/web/issue-1668/*.test.mjs; do node --test --test-concurrency=1 "$test"; done
node experiments/formal_ai_subagent/issue-1668-tasks.mjs          # 23 of 23 pass
node experiments/issue-1668/route-probe.mjs 'Как пользоваться OBS для записи видео с экрана компьютера?'
```

The probes in [`experiments/issue-1668/`](../../../experiments/issue-1668/) replay captured requests (`replay-request.mjs`, `patch-request-context.mjs`), list server turns (`list-server-turns.mjs`) and show the report plan, question rounds and routing for a prompt.
