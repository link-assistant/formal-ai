# A missing message in a readable memory export

[Report and reproduction](https://github.com/link-assistant/formal-ai/issues/1729) ·
[Expanded scope](https://github.com/link-assistant/formal-ai/issues/1729#issuecomment-8293231902) ·
[Pull request](https://github.com/link-assistant/formal-ai/pull/1730)

## What happened

| Time in UTC | Observation |
| --- | --- |
| 2026-12-31 04:13:18 | Teppei Ohira reported that the browser module in a Node VM lost both LF and CRLF bodies. The control kept its one-line body. The tested revision was `49bdf1782`, with memory blob `cb9523e2e2b0ef307883b139e84304223585bb5c`. |
| 04:23:01 | Eleven checks on placeholder `75166b0a7` required action before jobs could start. They supplied no test diagnostics. |
| 04:25–04:26 | [The draft attempt](https://github.com/link-assistant/formal-ai/actions/runs/52899608239) stopped. Its log at line 11364 records missing references. The planner treated names in the inline example, including `repro.mjs` and `console.log`, as files to locate. Line 12326 records unresolved references and line 12405 records the unverified serving identity. The [issue update](https://github.com/link-assistant/formal-ai/issues/1729#issuecomment-8244133288) awards zero credit. |
| 2027-01-01 23:09:41 | The maintainer requested a safety and portability review, readable notation, Japanese support, a case study and upstream reports. There were no child issues. |
| 2027-01-02 | Replayed the original script, tested both event and bundle paths, reproduced a separate carriage-return bug and exercised an offline Japanese worker. The local JS Formal AI repair attempt stopped at `SourceRepairOperatorUnavailable` without reading a file. This patch is an external Codex bootstrap with zero autonomous Formal AI authorship credited. |

The [upload warning](https://github.com/link-assistant/formal-ai/pull/1730#issuecomment-8244127144)
gave the gist permission failure. Lines 12290–12299 also show the later branch
fallback failing on an ignored path. [Hive Mind issue 4473](https://github.com/link-assistant/hive-mind/issues/4473)
includes a reproducer, an artifact workaround and a suggested change to how
failures are collected. The [session](https://github.com/link-assistant/formal-ai/actions/runs/52899608239/artifacts/18302714468)
and [other run evidence](https://github.com/link-assistant/formal-ai/actions/runs/52899608239/artifacts/18302523394)
were recoverable from Actions.

The local investigation archive under `dev/log/issues/1729/pulls/1730/`
contains the issue and PR snapshots, all three PR discussion feeds, run
metadata, log downloads and errors, extracted artifacts, upstream references,
before/after output and test logs. Raw captures remain ignored under repository
policy. The synthetic fixture and screenshots here can be shared without
publishing raw session data.

## Reproduce and inspect

Run the JavaScript block from the issue in the repository root with
`node --input-type=module` on stdin. The original writer inserted a physical
line break between the opening and closing quotes. The reader split the
document into lines and required an entire quoted value on one line. Neither
fragment matched, so the event retained its ID and role and silently lost
its body. No database, network, model or locale was needed to trigger this.

| Input shown as JSON | Original imported content | Repaired imported content |
| --- | --- | --- |
| `"one line"` | `"one line"` | `"one line"` |
| `"first line\nsecond line"` | absent | `"first line\nsecond line"` |
| `"first line\r\nsecond line"` | absent | `"first line\r\nsecond line"` |

A Playwright probe loaded the actual browser module, saved a Japanese message
in IndexedDB, exported, cleared, imported and saved it again. The page compares
the final stored string with the original. It uses the same Japanese label in
both captures to isolate the codec change.

| Original codec | Repaired codec |
| --- | --- |
| ![IndexedDB round trip loses the body](before.png) | ![The Japanese message survives exactly](after.png) |

## Decisions and checks

- **Message fidelity.** Escape backslash, quote, LF, CR and tab at the scalar
  boundary, decode one recognized pair at a time and leave unknown escapes
  alone. A literal `\n` must survive as two characters. Legacy broken records
  can already be missing a field. Guessing where a lost quote ended could
  consume a neighboring event, so recovery requires the original text.
- **All memory paths.** The browser log, full export, bundle alias and local
  preferences now share the same rules as server, planner and native memory.
  Empty strings stay present. Simple evidence keeps its existing compact
  spelling. A pipe or empty member needs repeated `evidenceItem` children to
  preserve order and boundaries. Preserve demo flags. Check the same
  [wire bytes](../../../rust/tests/fixtures/memory-multiline.lino) in
  [JavaScript](../../../rust/tests/web/browser-seed-byte-roundtrip.test.mjs) and
  [Rust](../../../rust/tests/fixtures/memory-seed-byte-roundtrips.rs).
- **Bundles and transport.** A marked literal seed can include a real CR
  before LF. Stripping all CRs corrupts it, while keeping the CR from a
  CRLF transport breaks structural matching. Use the header to decide
  whether to remove one transport CR. Check raw seed bytes, metadata,
  preferences and messages together and retain the legacy unmarked reader.
- **Untrusted input.** A newline followed by a field or event lookalike must
  stay inside its value. Restrict preference keys to the reader grammar,
  keep the event header authoritative and ignore prototype assignments.
  The regression checks forged records and identity changes. The repository
  dependency audit also exposed stale dependency resolutions. Refresh the
  affected locks and compatibility packages, rerun the audit and test the
  matcher adapters. This audit covers known advisories in checked packages.
- **Native Japanese.** The original registry had no Japanese entry and the
  translation worker had a second, fixed script list. Ship the UI catalogs,
  language rules, meaning surfaces, response templates, operations and
  translation routes with the application. Count Han with kana when both
  occur. Accept explicitly Japanese kanji surfaces while preserving Chinese
  detection for ambiguous Han-only input. Check the
  [six protocol suites](../issue-706/coverage-ja.lino), the UI key inventory,
  all operation triggers and offline responses. As for Spanish, the registry
  reports partial meaning coverage and an explicit gap for uncovered intents.
  Adding a calculation meaning also changed ranking for English “find”.
  Providing the Japanese forms of the competing meanings preserves Spanish
  “encuentra”. Keep the existing twenty ordered benchmark pairs intact.
- **Diagnostics.** The exported bytes and parsed fields locate both failures
  deterministically. The tests give exact differences without logging
  private message content in normal operation.

## Comparison with related projects

[Links Notation](https://github.com/link-foundation/links-notation)
supports multiline quoted references. The existing portable log is a
line-oriented subset with readers in several runtimes. Changing only its
writer to literal multiline references would break those readers.
[lino-objects-codec](https://github.com/link-foundation/lino-objects-codec)
defaults to a readable tree and offers a separate one-line representation.
Both round trips in 0.9.6 preserved Japanese text, CRLF and tabs in the
probe. Its tagged percent escapes require its own reader. The compatible
choice here is the existing Rust spelling with visible Unicode and only
structural escapes.

[meta-ontology](https://github.com/link-foundation/meta-ontology) describes
self-defining structures. Keep named parent and child records for the bundle,
events and repeated evidence. Avoid synthetic numeric identifiers or encoded
blobs for ordinary text. [meta-language](https://github.com/link-foundation/meta-language)
and [universal-translator](https://github.com/link-foundation/universal-translator)
motivate testing the same structured meaning through different projections.
Use one shared wire fixture and translate via seed meanings, retaining the
original terms as round-trip checks. The failing path used Formal AI's own
line parser. No defect in those five projects was reproduced.

## Repeat the focused checks

Run each file separately from the repository root.

```sh
for test in browser-seed-byte-roundtrip browser-modules \
  server-memory-schema server-memory-upgrade worker-unknown-language \
  issue-0117-i18n-catalog round-trip-translation
do
  node --test --test-concurrency=1 "rust/tests/web/$test.test.mjs" || exit 1
done
node scripts/language-protocol.mjs --language ja --check
node rust/tests/e2e/scripts/check-i18n-catalog.mjs
node scripts/translate-js-rust.mjs --verify
```

The first three memory tests failed against the original writer. The fourth
failed independently with CRLF transport before the header check. Native
tests live in the fixture and unit suites. The hosted worker regeneration
workflow binds the compiled worker to its actual source inputs.

## Checking the shipped language paths

The old browser binary returned `zh` for `漢字の判定` even after the source
detector returned `ja`. The [hosted regeneration](https://github.com/link-assistant/formal-ai/actions/runs/53280843526)
compiled the selected source. The worker test now calls the shipped binary
directly, checks both Japanese and Chinese, and projects `りんごは果物です`
through `P31(Q89, Q3314483)` and back.

Three existing tests exposed gaps when the language registry grew.
`language-test-coverage` needed a real Japanese source-writing request,
`issue-1582-permissions` lacked a Japanese answer for the client APIs, and
`server-telegram-exec` found no Japanese description for `state_dir`.
Add source forms and a composition rule, seed the permission answer, and
translate all 141 Telegram settings, replies and notices. Check exact
operands, template slots and quoted requests. In particular, removing
Japanese opening quotes while normalizing a translation request could
mistake the quoted text for a request for internet access guidance. The
worker and native handler now check the original leading character first.

## Replaying the first CI run

[Layered CI](https://github.com/link-assistant/formal-ai/actions/runs/53280848430)
also checked data consumers beyond the browser. The scheduling replay compared
923 suites with 922 recorded owners. Keeping the four new cases in the
browser seed round-trip suite restored both timing replays. The governed
specification inventory stored the permissions catalog in three desktop
cases. Comparing all 1,192 cases showed only those three bodies and their
hashes changed. Preserve the recorded timing data and regenerate the catalog
witness through its reviewed reader.

The translation seed grew to 1,477 lines. Using compact lexemes for language
names and request markers brought it to 1,267. The parsed objects for all 55
meanings were identical before and after compaction. The historical comparison
checks every original field and permits the additional Japanese lexemes.
Keep the new agent responses in the continuation file so the older partition
remains reproducible byte for byte.

The offline release timeline also checks titles against its cached sources.
The original historical captures lacked Japanese labels. Supplement only
the labels from [Wikidata EntityData](https://www.wikidata.org/wiki/Special:EntityData/Q182212.json),
keep the existing film selection, release dates and query digest, and rebuild
the LiNo copies with the repository codec. The source revisions for this
supplement are recorded below. Run
`python3 -B scripts/ground-release-timelines.py --check` to verify the offline
replay.

| Entity | Wikidata revision |
| --- | --- |
| Q110152284 | [2584042723](https://www.wikidata.org/wiki/Special:PermanentLink/2584042723) |
| Q113244935 | [2593548686](https://www.wikidata.org/wiki/Special:PermanentLink/2593548686) |
| Q182212 | [2580914876](https://www.wikidata.org/wiki/Special:PermanentLink/2580914876) |
| Q190145 | [2588798181](https://www.wikidata.org/wiki/Special:PermanentLink/2588798181) |
| Q229808 | [2584049180](https://www.wikidata.org/wiki/Special:PermanentLink/2584049180) |
| Q23010088 | [2583597010](https://www.wikidata.org/wiki/Special:PermanentLink/2583597010) |
| Q27985819 | [2593565225](https://www.wikidata.org/wiki/Special:PermanentLink/2593565225) |
| Q29588607 | [2574208757](https://www.wikidata.org/wiki/Special:PermanentLink/2574208757) |
| Q4254026 | [2582822281](https://www.wikidata.org/wiki/Special:PermanentLink/2582822281) |
| Q484442 | [2579513510](https://www.wikidata.org/wiki/Special:PermanentLink/2579513510) |
| Q68934496 | [2593344650](https://www.wikidata.org/wiki/Special:PermanentLink/2593344650) |
| Q76448600 | [2592437432](https://www.wikidata.org/wiki/Special:PermanentLink/2592437432) |
