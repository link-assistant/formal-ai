# Benchmark Catalog

This is the single, central catalog of **every AI benchmark this repository has
ever touched** — across all issues and their solutions. It is produced by
scanning the executable benchmark fixtures under [`data/benchmarks/`](../data/benchmarks/),
their license provenance in [`data/benchmarks/LICENSES.md`](../data/benchmarks/LICENSES.md),
and the Rust ratchet tests that keep each suite honest.

The repository never vendors full upstream datasets. Each suite either pins the
exact upstream revision and license for a small reviewable slice, or records
source provenance for download-on-test integration. Only permissive licenses
(`MIT`, `Apache-2.0`, `CC-BY-4.0`) are imported.

## Suites at a glance

| Suite | Issue(s) | Fixture | Ratchet test | `minimum_pass_count` |
| --- | --- | --- | --- | --- |
| Permissive industry slice | #304, #317 | [`industry-suite.lino`](../data/benchmarks/industry-suite.lino) | `issue_304_benchmark_suite_reports_pass_fail_counts` | 13 |
| Multilingual coding-modification | #362 | [`coding-modification-suite.lino`](../data/benchmarks/coding-modification-suite.lino) | `issue_362_multilingual_multi_turn_coding_modification_ratchet` | 4 |
| Text/code edit profile | #408 | [`text-manipulation-suite.lino`](../data/benchmarks/text-manipulation-suite.lino) | `issue_408_text_code_edit_profile_passes_local_ratchet` | 1440 |
| Procedural how-to / instruction-following | #444 | [`procedural-howto-suite.lino`](../data/benchmarks/procedural-howto-suite.lino) | `issue_444_procedural_howto_suite_routes_each_case` | 12 |
| Nemotron training-data sample ingestion | #482 | [`nemotron-training-samples.lino`](../data/benchmarks/nemotron-training-samples.lino) | `issue_482_nemotron_training_ingestion_ratchet_passes_all_samples` | 10 |
| Held-out algorithm discovery | #531 | [`issue-531-algorithm-traces.lino`](../data/benchmarks/issue-531-algorithm-traces.lino) | `repeated_event_sequences_become_a_validated_parameterized_algorithm` | 1 |
| Repository world-model canaries | #1138 | [`repository-world-model-canaries.lino`](../data/benchmarks/repository-world-model-canaries.lino) | `issue_1138_repository_world_model::an_unrelated_case_completes_only_with_matching_evidence_for_every_goal` | 3 canaries, requirement-complete |
| TRIZ selection points | #901 | [`selection-triz.lino`](../data/benchmarks/selection-triz.lino) | `issue_1138_selection_heuristics::a_held_out_paraphrase_produces_the_same_split_shape_and_imbalance` | 20 |
| Telegram execution outcomes | #1138 | [`telegram-execution-outcomes.lino`](../data/benchmarks/telegram-execution-outcomes.lino) | `issue_1138_telegram_execution::telegram_without_a_backend_is_honest_in_five_languages` | 5 languages × 2 permission outcomes |
| External (upstream) harness | #698, #923 | [`external-results.lino`](../data/benchmarks/external-results.lino) | `external_benchmarks::recorded_upstream_pass_count_may_never_regress` | per suite, see below |
| bAbI-style world-state tracking | #702 | [`world-state-tracking-suite.lino`](../data/benchmarks/world-state-tracking-suite.lino) | `issue_702_world_state_suite_tracks_each_case` | 16 |
| Held-out computer-use generalization | #707 | [`computer-use-generalization.lino`](../data/benchmarks/computer-use-generalization.lino) | `every_synthesized_plan_executes_with_every_step_verified` | 12 |
| Search-fusion learning generalization | #709 | [`search-fusion-learning-generalization.lino`](../data/benchmarks/search-fusion-learning-generalization.lino) | `approved_recipe_round_trips_and_executes_a_held_out_task` | 1 |
| Dynamic coding discovery paraphrases | #710 | [`coding-discovery-paraphrases.lino`](../data/benchmarks/coding-discovery-paraphrases.lino) | `coding_discovery::multilingual` | 25 |
| Composition from retrieved sources | #1138 B2 | [`coding-composition-from-sources.lino`](../data/benchmarks/coding-composition-from-sources.lino) | `coding_discovery::multilingual` | 25 |
| Live concept-lookup paraphrases | #1138 B1 | [`concept-lookup-paraphrases.lino`](../data/benchmarks/concept-lookup-paraphrases.lino) | `issue_1138_universal_loop_lookup` | 10 |
| Deep requirement formalization | #1138 B4 | [`formalization-depth-requirements.lino`](../data/benchmarks/formalization-depth-requirements.lino) | `issue_1138_formalization_depth` | 10 |
| Verifiable-task paraphrases | #1138 B8 | [`verifiable-task-paraphrases.lino`](../data/benchmarks/verifiable-task-paraphrases.lino) | `verifiable_task` | 30 |
| Handler-family paraphrases | #1138 B9 | [`handler-family-paraphrases-suite.lino`](../data/benchmarks/handler-family-paraphrases-suite.lino) | `issue_1138_family_migration` | seed-defined |
| Capability-routing paraphrases | #1138 B10 | [`capability-routing-suite.lino`](../data/benchmarks/capability-routing-suite.lino) | `issue_1138_capability_routing` | seed-defined |
| Self-use: live concept lookup | #1138 B1 | [`self-use-concept-lookup.lino`](../data/benchmarks/self-use-concept-lookup.lino) | `issue_1138_self_use_concept_lookup` | observation corpus |
| Self-use: verifiable tasks | #1138 B8 | [`self-use-verifiable-task.lino`](../data/benchmarks/self-use-verifiable-task.lino) | `issue_1138_self_use_verifiable_task` | observation corpus |
| Self-use: intent routing | #1138 B10 | [`self-use-intent-routing.lino`](../data/benchmarks/self-use-intent-routing.lino) | `issue_1138_self_use_intent_routing` | observation corpus |
| Self-use: prerequisite recovery | #1138 B6 | [`self-use-prerequisite.lino`](../data/benchmarks/self-use-prerequisite.lino) | `issue_1138_self_use_toolchain` | observation corpus |
| Self-use: repository workspace | #1138 B3 | [`self-use-repository-workspace.lino`](../data/benchmarks/self-use-repository-workspace.lino) | `issue_1138_self_use_repository_workspace` | observation corpus |
| Multilingual local-path discovery | #819 | [`local-path-discovery-suite.lino`](../data/benchmarks/local-path-discovery-suite.lino) | `local_path_discovery_benchmark_routes_every_case_to_find` | 56 |
| Workspace-change learning generalization | #848 | [`workspace-change-learning-generalization.lino`](../data/benchmarks/workspace-change-learning-generalization.lino) | `only_a_green_named_review_promotes_and_replays_the_held_out_rewrite` | 1 |
| Equation-type corpus | #891 (from #406) | [`equation-type-corpus.lino`](../data/benchmarks/equation-type-corpus.lino) | `issue_891_equation_corpus_solves_every_type` | 72 (and ≥50 distinct verified types) |
| Question necessity | #920 | [`question-necessity-suite.lino`](../data/benchmarks/question-necessity-suite.lino) | `issue_920_question_necessity_benchmark_ratchets_down` | ≤60 questions per 100 tasks |
| Conversational wording variations | #933 (from #123) | [`conversational-variations-suite.lino`](../data/benchmarks/conversational-variations-suite.lino) | `conversational_variation_benchmark_routes_every_case` | 228 (and ≥5 wordings per case per language) |
| Formalization probe set (en/ru/hi/zh) | #1186 R10 | [`formalization/`](../data/benchmarks/formalization/) | `every_probe_formalizes_to_its_expected_clause` | 44 (≥10 per language; universal, existential, negation, relation) |

The `minimum_pass_count` column is the **curated** floor: it counts cases the
repository's own suite must pass before a run counts, and it never measures the
upstream score. The upstream scores are published in
[Honest current numbers](#honest-current-numbers), kept byte-honest against
`data/benchmarks/external-results.lino`; a curated number is never cited
without the upstream number beside it (`NON-GOALS.md`).

Related earlier work: issue **#103** introduced the competitor-derived prompt
matrix in [`rust/tests/unit/specification/prompt_variations.rs`](../rust/tests/unit/specification/prompt_variations.rs)
(greetings, farewells, identity, clarification, concept lookups, capabilities,
hello-world, basic math, refusal, idioms across English/Russian/Hindi/Chinese).
It is a prompt-category matrix rather than an imported third-party dataset, so it
has no `data/benchmarks/` fixture, but it is listed here for completeness because
it is where systematic, benchmark-style regression coverage began. See
[`docs/case-studies/issue-103/`](./case-studies/issue-103/).

## Sources by suite

### Permissive industry slice — issues #304 / #317

Vendors five upstream task prompts plus five self-authored held-out variants
(anti-memorization). Provenance and pinned revisions live in
[`data/benchmarks/LICENSES.md`](../data/benchmarks/LICENSES.md).

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| HumanEval | MIT | programming | <https://github.com/openai/human-eval> |
| Mostly Basic Python Problems (MBPP) | Apache-2.0 | programming | <https://github.com/google-research/google-research/tree/master/mbpp> |
| GSM8K | MIT | general problem solving | <https://github.com/openai/grade-school-math> |
| MATH | MIT | math | <https://github.com/hendrycks/math> |
| BIG-bench `object_counting` | Apache-2.0 | general problem solving | <https://github.com/google/BIG-bench> |

### Multilingual coding-modification — issue #362

Download-on-test manifest (external parquet files cached under
`target/formal-ai-benchmarks`, never checked in) plus four self-authored
multilingual `reverse_sort` prompts (en/ru/hi/zh).

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| CanItEdit | MIT | code editing | <https://github.com/nuprl/CanItEdit> |
| HumanEvalFix (HumanEvalPack) | MIT | program repair | <https://huggingface.co/datasets/bigcode/humanevalpack> |
| EDIT-Bench | Apache-2.0 | code editing | <https://github.com/waynchi/editbench> |

### Procedural how-to / instruction-following — issue #444

Records source provenance with pinned `source_ref` revisions for six
instruction-following / assistant-dialog benchmarks. Twelve self-authored cases
(upstream-derived + held-out paraphrases) exercise the deterministic procedural
routing path.

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| IFEval (Instruction-Following Eval) | Apache-2.0 | instruction following | <https://github.com/google-research/google-research/tree/master/instruction_following_eval> |
| Super-NaturalInstructions | Apache-2.0 | instruction following | <https://github.com/allenai/natural-instructions> |
| Self-Instruct | Apache-2.0 | instruction following | <https://github.com/yizhongw/self-instruct> |
| OpenAssistant Conversations (OASST1) | Apache-2.0 | assistant dialog | <https://huggingface.co/datasets/OpenAssistant/oasst1> |
| BIG-bench | Apache-2.0 | reasoning | <https://github.com/google/BIG-bench> |
| MMLU | MIT | knowledge | <https://github.com/hendrycks/test> |

### Nemotron training-data sample ingestion — issue #482

Records ten deterministic random samples from NVIDIA's Nemotron 3 Ultra legal
training-data shard. The fixture imports only compact row metadata, SHA-256
digests, and short excerpt previews; the sampler uses Hugging Face
datasets-server `rows` requests with `length=1` and does not download parquet
files or full splits.

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| Nemotron Pretraining Legal v1 | CC-BY-4.0 | legal training-data ingestion | <https://huggingface.co/datasets/nvidia/Nemotron-Pretraining-Legal-v1> |

### Held-out algorithm discovery — issue #531

Records three self-authored event traces. Two support traces establish a
repeated `fetch → normalize → persist` episode while the held-out trace changes
the subject binding. The ratchet requires the link-native learner to infer the
shared dataflow, parameterize the changing value, reproduce the held-out trace
losslessly, and keep the resulting algorithm inert until explicit approval.
No third-party benchmark payload is imported.

### Recursive discovery and self-use — issue #1138

The six held-out paraphrase suites above exercise one shared discovery loop at
different boundaries: retrieve missing concepts, compose procedures from
sources, formalize requirements to observed primitives, derive verifiable
answers, select handler families, and route capabilities. Their cases are
self-authored in English, Russian, Hindi, Chinese, and Spanish; benchmark words
and expected answers are not embedded in production code. The five `self-use-*`
fixtures are a separate observation layer: they preserve prompts and measured
outcomes from real Formal AI sessions, including failures, without turning
those observations into accepted answers or a pass floor. No third-party
payload is imported by these suites; source licenses and retrieval evidence are
recorded by the runtime artifacts each case produces.

### Deep formalization of unfamiliar requirements — issue #1138 B4

Ten held-out requirements — two families (`isogram_requirement`,
`lipogram_procedure`) in en, ru, hi, zh and es — live in
[`data/benchmarks/formalization-depth-requirements.lino`](../data/benchmarks/formalization-depth-requirements.lino).
Neither family says what its key term means, so coverage can only come from the
trusted sources. Every run is offline, replaying the committed plan 01 captures
(`rust/tests/fixtures/issue-1138-b1`) through the registry lookup; the per-language
grounded ratio and the observed-primitive count below are measured, never
asserted as targets (`rust/tests/unit/issue_1138_formalization_depth.rs`,
`rust/tests/integration/issue_1138_formalization_agent.rs`).

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| Wiktionary (per-language extracts API) | CC BY-SA 3.0 | dictionary | <https://www.wiktionary.org> |
| Open English WordNet 2024 | CC BY 4.0 | lexical database | <https://en-word.net> |
| Wikipedia article summaries | CC BY-SA 4.0 | encyclopedia | <https://www.wikipedia.org> |

Measured 2026-09-18, cold-offline over the committed captures — needs raised /
grounded / unresolved per requirement, and the observed-primitive count of the
nine-primitive knowledge base:

| Family | en | ru | hi | zh | es |
| --- | --- | --- | --- | --- | --- |
| `isogram_requirement` needs grounded | 1 of 15 | 0 of 5 | 0 of 5 | 1 of 5 | 1 of 27 |
| `lipogram_procedure` needs grounded | 1 of 19 | 0 of 7 | 0 of 6 | 0 of 6 | 0 of 8 |
| observed primitives (all ten) | 1 of 9 | 1 of 9 | 1 of 9 | 1 of 9 | 1 of 9 |

The table is the honest reading, not a shortfall to paper over. Only the
English and Spanish surfaces have captured definitions, so only those runs
ground their key concept (the zh isogram run matches the Latin-script
`isogram`); ru and hi are measured unserved, and those runs report every need
unsatisfiable with its exact span rather than a stored sentence. Grounding adds
no nine-primitive coverage: a grounded concept is a concept-graph record with
its source URL, sha256 and license, so the observed-primitive count stays 1 of 9
(the annotation carrying the preserved span) in every language, and depth is
reported as `needs_raised` / `needs_grounded`, never as primitive inflation.

### bAbI-style world-state tracking — issue #702

Sixteen self-authored dialogues in all four supported languages (en/ru/hi/zh),
each stating facts and a wish and then asking what is left; the solver must
answer from the current→target difference of its symbolic world model. Half the
cases are held-out paraphrases with different entities and query wordings. **No
upstream text is imported** — only the *shape* of the upstream task is
reproduced (the local-profile convention of issue #408), so the recorded licenses
are attribution for the task design, not for vendored data.

| Source | License | Domain | Upstream |
| --- | --- | --- | --- |
| bAbI tasks 1 / 2 / 6 | CC-BY-3.0 (shape only, no text imported) | state tracking | <https://github.com/facebookarchive/bAbI-tasks> |
| Everyday goal-directed assistant dialogues | CC-BY-4.0 | assistant dialog | <https://github.com/link-assistant/formal-ai> |

### Equation-type corpus — issue #891 (requirement from #406)

Seventy-two self-authored equation types, each replayed through the production
entry point (`FormalAiEngine::answer`) and each carrying the **exact answer the
engine produced** — the expectations are observed, never hand-written
(`cargo run --manifest-path rust/Cargo.toml --example issue_891_equation_probe`). The ratchet fails below 50
distinct verified types or below the recorded pass count, which satisfies the
issue #406 requirement of at least fifty verified equation-type examples.
No third-party benchmark payload is imported.

| Category | Types | What it covers |
| --- | --- | --- |
| `linear_one_operation` | 10 | one inverse operation: `x + 2 = 5`, `100 - x = 42`, `-2 * x = 8`, decimal and fractional roots |
| `linear_multi_operation` | 12 | two or more steps: parentheses on both sides, like terms, fractional terms, unknown on both sides |
| `placeholder_unknown` | 8 | `?` and `*` placeholders standing in for the unknown, spaced and unspaced |
| `symbolic_multi_variable` | 7 | isolation with a symbolic right-hand side (`2 * x + 3 * y = 12` → `x = 6 - 1.5*y`) |
| `polynomial` | 14 | degree 2–5 with rational roots, double roots, pure powers, placeholder squares |
| `natural_language_wrapper` | 18 | equation-solving cues in every registered language (en/ru/zh/hi/es) |
| `evaluation_and_percent` | 3 | `2*2+2=?`, trailing `?`, `8% of x = 4` |

Recorded upstream / stack limitations (`benchmark_limitation` records — asserted
to keep failing *loudly*, never with a fabricated answer):

| Gap | Where | Example | Behaviour |
| --- | --- | --- | --- |
| Irrational roots | link-calculator | `x^2 - 2 = 0` | `calculation_error` (rational roots only) |
| Complex roots | link-calculator | `x^2 + 1 = 0` | `calculation_error` |
| Degenerate / contradictory | link-calculator | `0 * x = 5` | `calculation_error`, not "no solution" |
| Identity | formal-ai | `x = x` | `unknown` (no calculation signal) |
| Unit-carrying equations | link-calculator | `x kg = 1000 g` | `calculation_error` (units not converted before solving) |
| Named-unknown declarations | formal-ai | `What is x if x + 7 = 12?` | `calculation_error` (the `x if …` declaration is not stripped) |
| Command-shaped prompts | formal-ai | `Find x: 5 * x = 45` | `agent_suggestion` (`find` is claimed by the shell router) |

### Question necessity — issue #920

Five self-authored tasks cover required clarification, autonomous factual
research, proof follow-up reduction, and answerable arithmetic. The ratchet
counts only questions with a replayable `question_necessity:asked` event and
caps the frequency at 60 per 100 tasks; future changes may lower but not raise
that seed-defined maximum. No third-party benchmark payload is imported.

### Conversational wording variations — issue #933 (requirement from #123)

Records 228 self-authored prompts: at least five distinct wordings for each of
ten conversational cases in each of English, Russian, Hindi and Chinese, split
into one partition file per language. Each case records the intent, the evidence
link and the exact answer that wording produces, and every prompt was verified
against the engine before it was committed. Two prompts count as one wording
unless they differ in more than case, punctuation, symbols or spacing, so
re-punctuating a phrase cannot fill a group. The floor is enforced outside the
Rust suite as well, by the `check:variation-floor` CI gate. No third-party
benchmark payload is imported. See
[`docs/case-studies/issue-933/`](./case-studies/issue-933/README.md).

### Multilingual local-path discovery — issue #819

Records 56 self-authored prompts spanning English, Russian, Hindi, and Chinese,
the three local scopes, and file/directory targets. Every case must select the
shell tool, emit a bounded `find` command with the expected root and predicate,
and avoid web search. The suite has no imported payload or upstream license.

### Search-fusion learning generalization — issue #709

Records a self-authored held-out research task that is intentionally absent
from the two successful executions used to infer the search-fusion recipe. The
ratchet restores the reviewed recipe from its content-addressed ledger and
requires it to execute that unseen task with complete statement provenance,
ranked sources, semantic merging, and query-language deformalization. No
third-party benchmark payload is imported.

### Workspace-change learning generalization — issue #848

Records two self-authored training identifiers and one unseen equivalent
identifier rewrite. The ratchet verifies that observations with distinct task
and execution fingerprints produce only an inert candidate, then requires a
zero-failure gate and named human approval before the content-addressed recipe
can execute the held-out rewrite. No third-party benchmark payload is imported.

### Text/code edit profile — issue #408

The broadest map: 48 referenced edit/reasoning/coding/QA benchmarks recorded as
source provenance, each backed by 30 self-authored deterministic edit cases (no
upstream payloads vendored). The full list, in fixture order:

| Source | Domain | Upstream |
| --- | --- | --- |
| CoEdIT | text editing | <https://github.com/vipulraheja/coedit> |
| EditEval | text editing | <https://github.com/facebookresearch/EditEval> |
| InstrEditBench / FineEdit | fine-grained text editing | <https://arxiv.org/html/2502.13358v2> |
| CodeEditorBench | code editing | <https://github.com/CodeEditorBench/CodeEditorBench> |
| CanItEdit | code editing | <https://github.com/nuprl/CanItEdit> |
| EDIT-Bench | code editing | <https://github.com/waynchi/editbench> |
| HumanEvalFix (HumanEvalPack) | program repair | <https://huggingface.co/datasets/bigcode/humanevalpack> |
| SWE-bench | repository patch | <https://www.swebench.com/> |
| HumanEval | programming | <https://github.com/openai/human-eval> |
| Mostly Basic Python Problems (MBPP) | programming | <https://github.com/google-research/google-research/tree/master/mbpp> |
| GSM8K | math word problem | <https://github.com/openai/grade-school-math> |
| MATH | competition math | <https://github.com/hendrycks/math> |
| BIG-bench | broad language tasks | <https://github.com/google/BIG-bench> |
| MMLU | knowledge QA | <https://github.com/hendrycks/test> |
| MMLU-Pro | knowledge QA | <https://github.com/TIGER-AI-Lab/MMLU-Pro> |
| BIG-Bench Hard (BBH) | reasoning | <https://github.com/suzgunmirac/BIG-Bench-Hard> |
| HELM | evaluation harness | <https://github.com/stanford-crfm/helm> |
| AI2 ARC | science QA | <https://allenai.org/data/arc> |
| HellaSwag | commonsense completion | <https://rowanzellers.com/hellaswag/> |
| TruthfulQA | truthfulness | <https://github.com/sylinrl/TruthfulQA> |
| WinoGrande | commonsense coreference | <https://github.com/allenai/winogrande> |
| DROP | reading comprehension | <https://arxiv.org/abs/1903.00161> |
| SQuAD | reading comprehension | <https://rajpurkar.github.io/SQuAD-explorer/> |
| Natural Questions | open-domain QA | <https://ai.google.com/research/NaturalQuestions> |
| TriviaQA | reading comprehension | <https://nlp.cs.washington.edu/triviaqa/> |
| BoolQ | boolean QA | <https://github.com/google-research-datasets/boolean-questions> |
| CommonsenseQA | commonsense QA | <https://github.com/jonathanherzig/commonsenseqa> |
| IFEval | instruction following | <https://github.com/google-research/google-research/tree/master/instruction_following_eval> |
| GPQA | graduate reasoning QA | <https://github.com/idavidrein/gpqa> |
| MuSR | multi-step reasoning | <https://github.com/Zayne-sprague/MuSR> |
| LiveCodeBench | live coding | <https://github.com/livecodebench/livecodebench> |
| Berkeley Function Calling Leaderboard (BFCL) | tool calling | <https://gorilla.cs.berkeley.edu/leaderboard.html> |
| SimpleQA | factuality | <https://openai.com/index/introducing-simpleqa/> |
| MMMU | multimodal reasoning | <https://mmmu-benchmark.github.io/> |
| RULER | long context | <https://github.com/NVIDIA/RULER> |
| LongBench | long context | <https://github.com/THUDM/LongBench> |
| AlpacaEval | instruction following | <https://github.com/tatsu-lab/alpaca_eval> |
| MT-Bench | chat evaluation | <https://github.com/lm-sys/FastChat/tree/main/fastchat/llm_judge> |
| Arena-Hard | chat evaluation | <https://github.com/lm-sys/arena-hard-auto> |
| WildBench | instruction following | <https://github.com/allenai/WildBench> |
| MATH-500 | competition math | <https://github.com/openai/simple-evals> |
| AIME | competition math | <https://artofproblemsolving.com/wiki/index.php/AIME_Problems_and_Solutions> |
| MGSM | multilingual math | <https://github.com/google-research/url-nlp/tree/main/mgsm> |
| HumanEval+ | programming | <https://github.com/evalplus/evalplus> |
| MBPP+ | programming | <https://github.com/evalplus/evalplus> |
| MultiPL-E | multilingual programming | <https://github.com/nuprl/MultiPL-E> |
| APPS | programming | <https://github.com/hendrycks/apps> |
| DS-1000 | data science code | <https://github.com/xlang-ai/DS-1000> |

## External (upstream) results

Every suite above scores the solver against a small, reviewable slice that this
repository curates. Issue **#698** adds the opposite kind of measurement: a
harness that fetches the *unmodified upstream* case set at run time and reports
`passed / total` over the first N cases **in upstream order**, with no curated
subset and no invented floor. A low number is published as a low number.

The harness lives in [`rust/src/external_benchmarks/`](../rust/src/external_benchmarks/),
its provenance and results ledger is
[`data/benchmarks/external-results.lino`](../data/benchmarks/external-results.lino),
and the scheduled job that refreshes it is
[`.github/workflows/external-benchmarks.yml`](../.github/workflows/external-benchmarks.yml)
(weekly, plus `workflow_dispatch` with configurable core/SWE-bench slices).
Every pull request also compares the ledger with its fetched base revision.
Cached payloads are accepted only when their URL, immutable source revision,
byte length, and content id match the adjacent provenance record.

### Honest current numbers

Pinned by `docs_benchmarks::latest_external_rows_are_published_from_the_ledger`
(`rust/tests/unit/docs_benchmarks.rs`): every table row below must equal the latest
committed row for its suite in
[`data/benchmarks/external-results.lino`](../data/benchmarks/external-results.lino),
so editing this table without a matching ledger row — or the reverse — fails
CI. The same test holds `VISION.md` to every suite's latest passed/total and
`ROADMAP.md`, `ARCHITECTURE.md`, and `README.md` to the latest committed
HumanEval and MBPP rows, and
`docs_benchmarks::curated_pass_ratios_publish_an_upstream_comparison_beside_them`
refuses a curated ratio published without an upstream one beside it.

The latest committed rows are dated `2026-10-07`: both coding rows are full-slice
`--online` runs on solver version `0.352.1`, sharded into concurrently graded
windows (HumanEval in fourteen 12-case windows, run 37613780755; MBPP in
twenty-five 20-case windows, run 37622330993) whose total job fails unless every
case was graded. HumanEval rose from 14/164 (`2026-09-17`) to 21/164 and MBPP
from 60/500 `--online` (49/500 cold-offline, `2026-09-18`) to 68/500. The earlier
rows stay below as history, the 164-case MBPP cross-check scored 25/164, and the
`2026-09-15` first-20 rows remain as regression controls. Other suite rows remain
at their latest `2026-09-07` measurements:

| Suite | License | Slice | Grading | Passed | Total |
| --- | --- | ---: | --- | ---: | ---: |
| HumanEval | MIT | 164 | upstream unit test executed (`--online`, sharded) | 21 | 164 |
| HumanEval | MIT | 164 | upstream unit test executed | 14 | 164 |
| HumanEval | MIT | 20 | upstream unit test executed | 20 | 20 |
| MBPP | Apache-2.0 | 500 | upstream `test_list` asserts executed with live source discovery (`--online`, sharded) | 68 | 500 |
| MBPP | Apache-2.0 | 500 | upstream `test_list` asserts executed with live source discovery | 49 | 500 |
| MBPP | Apache-2.0 | 500 | upstream `test_list` asserts executed with live source discovery (`--online`) | 60 | 500 |
| MBPP | Apache-2.0 | 164 | upstream `test_list` asserts executed with live source discovery | 25 | 164 |
| MBPP | Apache-2.0 | 20 | upstream `test_list` asserts executed with live source discovery | 20 | 20 |
| GSM8K | MIT | 20 | final number vs. `####` gold | 2 | 20 |
| MATH (`prm800k` 500-problem split) | MIT | 20 | final `\boxed{...}` vs. gold | 0 | 20 |
| BIG-bench object counting | Apache-2.0 | 20 | historical numeric grader (invalid) | 0 | 20 |
| CoEdIT | Apache-2.0 | 20 | edited text vs. gold target | 0 | 20 |
| egg rewrite laws | MIT | 20 | structured `proof_outcome proven` | 20 | 20 |
| Ascent closure assertions | MIT | 20 | structured `proof_outcome proven` | 5 | 5 |
| SWE-bench Lite (dev) | MIT | 1 | official upstream instance tests executed | 0 | 1 |
| EditEval | — | — | `benchmark_unavailable` | — | — |

The seven historical object-counting ledger rows used a numeric grader that
discarded alternate targets and could not parse the first English target.
Their recorded totals remain visible as invalid grading evidence. New runs
compare the entire answer to every accepted string using BIG-bench's
[`exact_str_match`](https://github.com/google/BIG-bench/blob/092b196c1f8f14a54bbc62f24759d43bde46dd3b/bigbench/api/task_metrics.py#L267-L279).

The scheduled SWE-bench measurement now requests all 23 pinned dev cases. The
latest committed evidence is still the honest `0/1` row above: no `0/23` (or
better) row is published until the official evaluator has actually completed
that width. Ratchet history is keyed by `(suite, slice)`, so opening the
23-case series neither erases nor weakens the independent one-case history.

The 2026-09-15 empty-source-cache control scored HumanEval **20/20** and MBPP
**18/20** at the first-20 slice. The two remaining MBPP cases require externally
defined sequence knowledge: with `--online`, the solver searches official OEIS
JSON, follows a bounded cross-reference frontier, formalizes a strict arithmetic
or linear recurrence, verifies it against task examples, and reaches **20/20**.
Retrieved bytes live only in the ignored content-addressed cache; a fresh
offline run therefore reports those two gaps instead of relying on
benchmark-specific built-ins. The ledger's MBPP runner includes `--online` so
its result is exactly reproducible.

The 2026-09-17 HumanEval full-slice run repeats the same honesty at suite
width: the same session's cold-offline run honestly scored **9/164**; with
`--online`, live source discovery raised it to **14/164**, which is the
committed row and the suite's full-slice floor. The delta is the measured
live-source contribution, not a solver change — both runs used solver
`0.350.0` and the same seed corpus. The first committed MBPP full-slice row is
the cold-offline `2026-09-18` run at **49/500**: at suite width most cases need
retrieved context the offline run does not have, and that low number is
published as measured. The same day's `--online` full-slice run reached
**60/500** and set the suite's full-slice floor — the eleven-case delta is
live-source evidence at suite width, mirroring HumanEval.

`20 / 20` on egg and `5 / 5` on Ascent are the real measurements of the new
symbolic kernel against mechanically adapted declarations and assertions from
the pinned upstream Rust sources. The existing corpus rows remain recorded
exactly as measured: `2 / 20` on GSM8K, `0 / 20` on the other scored core
suites, and `0 / 1` on SWE-bench Lite. The ratchet makes every number a floor
that may never fall below.

The original SWE-bench row was withdrawn: it compared output with the gold
patch, which is not the SWE-bench pass criterion. Scheduled runs now use the
pinned official harness (`f7bbbb2…`) to apply a candidate patch in the upstream
container and execute the instance tests; the current `0 / 1` score came through
that evaluator. An evaluator, Docker, or parquet decoder failure becomes
`benchmark_unavailable`; it is never counted as a solver failure and never
replaced by an exact-diff proxy.

EditEval is recorded as `benchmark_unavailable` rather than being replaced by a
local proxy: the upstream repository ships an evaluation harness with no task
payload, and its constituent corpora fail the permissive-only policy (ASSET is
CC BY-NC 4.0, JFLEG is CC BY-NC-SA 4.0). The instructed-text-editing task family
is independently measured by the Apache-2.0 CoEdIT suite; that score is never
recorded as an EditEval result. Runtime download, decode, or upstream-schema
failures likewise produce a concrete `benchmark_unavailable` row so scheduled
runs do not silently lose the reason that no score exists.

The observed-primitive count for an unfamiliar document is recorded separately from
the nine declared kinds. Before issue #1138 B4 it was 2 of 9 in every language,
because an unrecognised sentence became a preserved span and nothing else; the
deep-formalization corpus records what it is now, per language, including the
languages where no source served a definition.

### Ratchet

`external_benchmark_suite.minimum_pass_count` only ever rises: a run that scores
higher raises the floor, a run that scores lower is a failure, and a pull request
that rewrites a recorded pass count downwards or deletes a recorded row is
reported as a regression by `external_benchmarks::ratchet::regressions`.
The pull-request workflow invokes `benchmark ratchet --base-ref
origin/${GITHUB_BASE_REF}`, so this comparison is exercised rather than merely
exposed as a library function.

Each scheduled run also writes proposal-only associative learning reports from
the failed case ids and evaluator details. These reports use Formal AI's shared
learning substrate and remain `awaiting_human_review`; no observed failure
automatically changes solver behavior or raises a floor.

### Running it

```sh
# List every upstream suite with license, provenance, and grading mode.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark list

# Run 20 real upstream HumanEval cases with live coding discovery
# (network + python3 required). Offline remains the default when omitted.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite humaneval --slice 20 --online

# Full-suite runs are the suite score; a first-20 slice is only a regression
# control and is never cited without its slice. Cold-offline is the default;
# `--online` adds live source discovery for externally defined knowledge.
# `--frontier-record` writes the per-suite failure frontier next to the row.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite humaneval --slice 164 --append --frontier-record data/meta/learning-frontier-upstream-benchmarks.lino
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite humaneval --slice 164 --online --append --frontier-record data/meta/learning-frontier-upstream-benchmarks.lino
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite mbpp --slice 500 --append --frontier-record data/meta/learning-frontier-upstream-benchmarks.lino
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite mbpp --slice 500 --online --append --frontier-record data/meta/learning-frontier-upstream-benchmarks.lino

# Replay the recorded failures as learning proposals, with the first page first.
formal-ai learn cycle --frontier upstream-benchmarks --from \
  data/meta/learning-frontier-upstream-benchmarks.lino \
  data/meta/learning-frontier-upstream-benchmarks-part*.lino --dry-run

# The forget/rediscover round trip: delete the discovered-procedure ledger,
# rediscover from the same trusted sources, and require the same content id.
cargo test --manifest-path rust/Cargo.toml --test unit coding_discovery::ledger -- --nocapture

# Refresh every suite locally. SWE-bench's pinned official Python harness and
# Docker are prerequisites the run discovers. `--allow-install` grants only the
# pinned workspace-scoped harness procedure; without it a missing harness is
# reported as unavailable instead of becoming a solver failure.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark run --suite all --slice 20 --online --allow-install --append

# Verify the monotonic ratchet without running any suite.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark ratchet

# Compare the current ledger with a real git baseline.
cargo run --manifest-path rust/Cargo.toml --bin formal-ai -- benchmark ratchet --base-ref origin/main

# The same end-to-end run as an ignored test (network + python3 required).
cargo test --manifest-path rust/Cargo.toml --test unit external_benchmarks -- --ignored --nocapture
```

## Associative learning reports

Attach the observation events as a fenced `lino` block in the same request as
the learning report's path. Copy the persisted event network you want to rank.
Report recipes select their subject and review requirements from the requested
report, then derive the observations and scores from the supplied network.
When the request lacks a complete event block, the planner asks for it before
scheduling a file write.

## How to run

Each suite is an executable ratchet — CI fails if the derived pass count drops
below the recorded `minimum_pass_count`.

```sh
# Industry slice (#304/#317)
cargo test --manifest-path rust/Cargo.toml --test unit issue_304_benchmark_suite_reports_pass_fail_counts -- --nocapture

# Multilingual coding-modification (#362)
cargo test --manifest-path rust/Cargo.toml --test unit issue_362_multilingual_multi_turn_coding_modification_ratchet -- --nocapture
# Optional network download-on-test integration:
FORMAL_AI_BULK_BENCHMARK=1 cargo test --manifest-path rust/Cargo.toml --test unit issue_362_external_edit_datasets_download_on_test_only -- --ignored --nocapture

# Text/code edit profile (#408)
cargo test --manifest-path rust/Cargo.toml --test unit issue_408_text_code_edit_profile_passes_local_ratchet -- --nocapture

# Procedural how-to / instruction-following (#444)
cargo test --manifest-path rust/Cargo.toml --test unit issue_444_procedural_howto_suite_routes_each_case -- --nocapture

# Nemotron training-data sample ingestion (#482)
cargo test --manifest-path rust/Cargo.toml --test unit issue_482_nemotron_training -- --nocapture

# Multilingual local-path discovery (#819)
cargo test --manifest-path rust/Cargo.toml --test unit local_path_discovery_benchmark_routes_every_case_to_find -- --nocapture

# Review-gated workspace-change generalization (#848)
cargo test --manifest-path rust/Cargo.toml --test unit only_a_green_named_review_promotes_and_replays_the_held_out_rewrite -- --nocapture

# Equation-type corpus (#891)
cargo test --manifest-path rust/Cargo.toml --test unit issue_891_equation_corpus -- --nocapture

# Conversational wording variations (#933)
cargo test --manifest-path rust/Cargo.toml --test unit conversational_variation_benchmark_routes_every_case -- --nocapture
npm run --prefix rust/tests/e2e check:variation-floor   # the per-language floor
```

## Conventions

- **Permissive only.** `MIT`, `Apache-2.0`, `CC-BY-4.0`. New sources must record
  their license and pinned revision before import.
- **No vendored datasets.** Slices pin a handful of upstream prompts; bulk data
  is downloaded on test into `target/formal-ai-benchmarks` (a build artifact).
- **Anti-memorization.** Each upstream-derived case ships a self-authored
  held-out / paraphrased variant so passing requires generalization, not recall.
- **Ratchet, never regress.** `minimum_pass_count` only rises after new cases
  pass locally and in CI.
- **Adding a benchmark.** Add its provenance record to the suite `.lino`, add
  cases, update [`data/benchmarks/LICENSES.md`](../data/benchmarks/LICENSES.md)
  when a payload slice is vendored, and add a row to the tables above so this
  catalog stays the complete index.

<!-- status:begin benchmarks -->
Generated from `data/benchmarks/external-results.lino`.

| Suite | Date | Slice | Passed | Total | Solver |
| --- | --- | ---: | ---: | ---: | --- |
| `ascent_transitive_closure` | 2026-09-07 | 5 | 5 | 5 | 0.347.0 |
| `coedit` | 2026-09-07 | 20 | 0 | 20 | 0.347.0 |
| `egg_math` | 2026-09-07 | 20 | 20 | 20 | 0.347.0 |
| `gsm8k` | 2026-09-07 | 20 | 2 | 20 | 0.347.0 |
| `humaneval` | 2026-10-07 | 164 | 21 | 164 | 0.352.1 |
| `math` | 2026-09-07 | 20 | 0 | 20 | 0.347.0 |
| `mbpp` | 2026-10-07 | 500 | 68 | 500 | 0.352.1 |
| `object_counting` | 2026-09-07 | 20 | 0 (invalid grader) | 20 | 0.347.0 |
| `swebench_lite` | 2026-09-07 | 1 | 0 | 1 | 0.347.0 |
<!-- status:end benchmarks -->
