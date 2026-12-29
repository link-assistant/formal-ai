//! Role constants for tooling and capability surfaces: definition-merge,
//! natural-language tool access, feature-capability questions, Playwright,
//! comparison and research tables, summary classification, coding-catalog
//! aliases, and Wikidata entity and property anchors (issue #386).
//!
//! Re-exported flat through [`super`] so every constant stays reachable as
//! `crate::seed::roles::ROLE_*` and `crate::seed::ROLE_*` (issue #386).

/// Semantic role: a request to merge definitions.
///
/// A word asking to merge or combine ("merge", "merged", "combine", "combined",
/// "fuse", "fusion", "объедин", "विलय", "合并"). Matched as a raw substring
/// through [`crate::seed::Lexicon::mentions_role_raw`] after the prompt is
/// lower-cased. The definition-merge handler requires it together with
/// [`ROLE_DEFINITION_ARTIFACT_REQUEST`]. Carried by `definition_merge_action`;
/// read by the Rust definition-merge handler and its JS worker mirror.
pub const ROLE_DEFINITION_MERGE_ACTION: &str = "definition_merge_action";
/// Semantic role: a request for a definition, translation, or encyclopedia entry.
///
/// A word naming such an artifact ("definition", "definitions", "translation",
/// "translations", "translated", "wikipedia", "определени", "परिभाषा", "定义").
/// Matched as a raw substring through
/// [`crate::seed::Lexicon::mentions_role_raw`] after the prompt is lower-cased.
/// The definition-merge handler requires it together with
/// [`ROLE_DEFINITION_MERGE_ACTION`]. Carried by `definition_artifact_request`;
/// read by the Rust definition-merge handler and its JS worker mirror.
pub const ROLE_DEFINITION_ARTIFACT_REQUEST: &str = "definition_artifact_request";
/// Semantic role: a phrase introducing the term whose definitions are merged.
///
/// A prefix phrase such as "definitions of" or "translation for", carried as a
/// prefix word form whose text before the slot marker is the phrase to locate.
/// The definition-merge handler scans the forms in declaration order through
/// [`crate::seed::Lexicon::role_word_forms`], filters to the prefix slot, finds
/// the first whose prefix appears in the prompt, and takes the text after it as
/// the term. The English forms are ordered longest-first so specific phrases win.
/// Carried by `definition_merge_marker`; read by the Rust definition-merge
/// handler and its JS worker mirror.
pub const ROLE_DEFINITION_MERGE_MARKER: &str = "definition_merge_marker";
/// Semantic role: a word that ends the term in a definition-merge prompt.
///
/// A boundary word such as "from", "using", "with", "by", "into", or "across".
/// Read through [`crate::seed::Lexicon::words_for_role`], reconstructed as a
/// space-padded token, and used to cut the extracted term at the earliest
/// boundary so the trailing source or method is trimmed away. Carried by
/// `definition_merge_tail_boundary`; read by the Rust definition-merge handler
/// and its JS worker mirror.
pub const ROLE_DEFINITION_MERGE_TAIL_BOUNDARY: &str = "definition_merge_tail_boundary";
/// Semantic role: a cue that the prompt is an explicit tool or API call.
///
/// The verbs "call", "invoke", "run" and the nouns "api", "tool" (plus their
/// translations). Read through [`crate::seed::Lexicon::mentions_role`] as whole
/// tokens; the natural-language-tool handler requires one of these together with
/// a named tool ([`ROLE_CALCULATOR_TOOL_NAME`] or [`ROLE_WEB_SEARCH_TOOL_NAME`])
/// before it treats the prompt as a direct tool call. Carried by
/// `tool_invocation_cue`; read by the Rust natural-language-tool handler.
pub const ROLE_TOOL_INVOCATION_CUE: &str = "tool_invocation_cue";
/// Semantic role: a surface word that names the calculator tool.
///
/// The English literal identifier `calculator` plus best-effort translations.
/// Read through [`crate::seed::Lexicon::mentions_role`] as a whole token; with a
/// co-occurring [`ROLE_TOOL_INVOCATION_CUE`] the natural-language-tool handler
/// routes the prompt to the `tool:calculator` capability. Carried by
/// `calculator_tool`; read by the Rust natural-language-tool handler.
pub const ROLE_CALCULATOR_TOOL_NAME: &str = "calculator_tool_name";
/// Semantic role: a surface word that names the web-search tool.
///
/// The English literal identifier `web_search` with its spaced and hyphenated
/// spellings, plus best-effort translations. Read through
/// [`crate::seed::Lexicon::mentions_role`] as a whole token; with a co-occurring
/// [`ROLE_TOOL_INVOCATION_CUE`] the natural-language-tool handler routes the
/// prompt to the `tool:web_search` capability. Carried by `web_search_tool`;
/// read by the Rust natural-language-tool handler.
pub const ROLE_WEB_SEARCH_TOOL_NAME: &str = "web_search_tool_name";
/// Semantic role: an explicit request to invoke the `local_shell` tool.
///
/// Whole phrases that bundle the verb and the tool name (`local_shell`, "local
/// shell tool", "invoke the shell tool", plus translations). Read through
/// [`crate::seed::Lexicon::mentions_role`] as whole tokens; decisive on its own,
/// so the handler does not also require a [`ROLE_TOOL_INVOCATION_CUE`] before it
/// routes the prompt to the `tool:local_shell` capability. Carried by
/// `local_shell_tool`; read by the Rust natural-language-tool handler.
pub const ROLE_LOCAL_SHELL_REQUEST_CUE: &str = "local_shell_request_cue";
/// Semantic role: a phrase introducing the argument of a tool call.
///
/// A marker such as "with query", "query", "with", or "for", carried in priority
/// order (longest first). When the argument is not delimited by backticks or
/// quotes, the handler reads the English forms through
/// [`crate::seed::Lexicon::words_for_role_in_languages`], reconstructs each as a
/// space-padded token, finds the first present in declaration order, and takes
/// the text after it as the argument. The non-English forms stay in the seed for
/// self-description. Carried by `tool_argument_marker`; read by the Rust
/// natural-language-tool handler.
pub const ROLE_TOOL_ARGUMENT_MARKER: &str = "tool_argument_marker";
/// Semantic role: plain-text payloads that report a failed tool operation.
///
/// Some client-owned tools return a successful transport envelope whose text
/// is only a provider denial, quota response, or other failure notice. These
/// multilingual forms live in `data/seed/meanings-tool-access.lino`; result
/// consumers query the role after normalizing the payload so failed operations
/// cannot be mistaken for grounded evidence.
pub const ROLE_TOOL_RESULT_FAILURE_SIGNAL: &str = "tool_result_failure_signal";
/// Semantic role: an explicit action requesting document formalization.
///
/// Multilingual surfaces live in `data/seed/meanings-agent-actions.lino` so
/// mentioning the Links Notation output format alone never implies mutation.
pub const ROLE_AGENT_ACTION_FORMALIZE_VERB: &str = "agent_action_formalize_verb";
/// Semantic role: a natural-language request to create a repository issue.
///
/// Surface templates live in `data/seed/meanings-agent-actions.lino`; the
/// agentic action router matches their open slot structurally, so adding a
/// language or phrasing is a data edit shared by every runtime.
pub const ROLE_AGENT_ACTION_REPORT_VERB: &str = "agent_action_report_verb";
/// Semantic role: the issue/bug/repository object of a report action.
pub const ROLE_AGENT_ACTION_REPORT_SUBJECT: &str = "agent_action_report_subject";
/// Semantic role: a noun phrase naming the report document itself
/// ("bug report", "отчёт об ошибке"); issue #1668.
pub const ROLE_AGENT_ACTION_REPORT_DOCUMENT: &str = "agent_action_report_document";
/// Semantic role: a compose verb ("compose", "составь") that files a report
/// only when it governs a report-document phrase; issue #1668.
pub const ROLE_AGENT_ACTION_REPORT_COMPOSE_VERB: &str = "agent_action_report_compose_verb";
/// Semantic role: an explicit incompleteness marker collected during a bounded
/// file analysis.
///
/// The multilingual surfaces live in `data/seed/meanings-coding-config.lino`.
/// The file-analysis planner turns those data-owned surfaces into the search
/// expression it sends to an advertised grep tool; source code therefore owns
/// the bounded search mechanism, not a fixed natural-language marker list.
pub const ROLE_FILE_ANALYSIS_GAP_MARKER: &str = "file_analysis_gap_marker";
/// Semantic role: an action asking to read an explicitly named local file.
///
/// Multilingual surfaces live in `data/seed/meanings-file-write.lino` alongside
/// the other general file-operation roles. The file-read router combines this
/// language signal with a local-path object, keeping broad verbs such as
/// "display" and "load" object-typed instead of treating them as web actions.
pub const ROLE_FILE_READ_ACTION_CUE: &str = "file_read_action_cue";
/// Semantic role: a verb that commands the in-place modification of an existing
/// file (issue #680).
///
/// A file-edit action word ("change", "replace", "edit", "modify",
/// "substitute", plus translations), carried by `file_edit_action` in
/// `data/seed/meanings-file-edit.lino`. Read as whole tokens through
/// [`crate::seed::Lexicon::role_word_forms`] by the deterministic edit-intent
/// recogniser ([`crate::agentic_coding::general_planner::compose_edit_request`]):
/// it evidences a file-*edit* intent (distinct from a create-file write)
/// independently of any pinned phrasing, so a request in any supported language
/// routes to the advertised edit tool instead of a prose description. The
/// create-file verbs ("create", "write", …) are deliberately absent so a write
/// is never misrouted as an edit.
pub const ROLE_FILE_EDIT_ACTION_CUE: &str = "file_edit_action_cue";
/// Semantic role: a word that introduces the replacement (new) text of a file
/// edit (issue #680).
///
/// A directional lead such as "to" ("change X to Y"), "with" ("replace X with
/// Y"), "into", or "by" (plus translations), carried by `file_edit_new_lead` in
/// `data/seed/meanings-file-edit.lino`. The edit-intent recogniser reads these
/// through [`crate::seed::Lexicon::role_word_forms`]: the span between the
/// action cue and the first new-lead after it is the *old* text, and the span
/// after the new-lead is the *new* text, so "replace foo with bar" recovers
/// `foo` → `bar` from the wording alone.
pub const ROLE_FILE_EDIT_NEW_LEAD_CUE: &str = "file_edit_new_lead_cue";
/// Semantic role: a word that introduces or names the file an edit applies to
/// (issue #680).
///
/// A positional or naming introducer ("in", "within", "inside", "of", "file",
/// plus translations), carried by `file_edit_target` in
/// `data/seed/meanings-file-edit.lino`. The edit-intent recogniser accepts a
/// file-looking token as the edit target only when it directly follows one of
/// these cues, so an incidental dotted token is not treated as a path. The
/// create-file destination "to" is deliberately absent here so "add hello to
/// config.txt" stays a *write*, not an edit.
pub const ROLE_FILE_EDIT_TARGET_CUE: &str = "file_edit_target_cue";
/// Semantic role: a verb that commands the creation or modification of a file
/// (issue #680).
///
/// A write action word ("create", "write", "save", "make", "generate",
/// "append", plus translations), carried by `file_write_action` in
/// `data/seed/meanings-file-write.lino`. Read as whole tokens through
/// [`crate::seed::Lexicon::role_word_forms`] by the deterministic general change
/// planner ([`crate::agentic_coding::general_planner`]): it evidences a
/// file-write *intent* independently of any pinned phrasing, so a request in any
/// supported language routes to the advertised write tool instead of a prose
/// description.
pub const ROLE_FILE_WRITE_ACTION_CUE: &str = "file_write_action_cue";
/// Semantic role: a marker phrase that constrains the *first line* of a file a
/// request asks to be produced (issue #1066).
///
/// A lead such as "the first line must be exactly", "whose first line is", or
/// "begin the file with the line" (plus translations), carried as
/// [`crate::seed::Slot::Prefix`] forms by `file_leading_line_constraint` in
/// `data/seed/meanings-file-write.lino`. It states a requirement about the file
/// rather than naming the whole payload, so it is deliberately separate from
/// [`ROLE_FILE_WRITE_CONTENT_LEAD`]: the bytes after the marker are the opening
/// line only, and the rest of the file still has to be composed. The
/// evidence-record route reads it through
/// [`crate::seed::Lexicon::role_word_forms`] so a caller who pins a machine-read
/// header ("the first line must be exactly `node_path=1.1.2`") gets that header
/// verbatim without the request being mistaken for a literal-content write.
pub const ROLE_FILE_LEADING_LINE_CONSTRAINT_LEAD: &str = "file_leading_line_constraint_lead";
/// Semantic role: a marker phrase that introduces the literal content of a file
/// to be written (issue #680).
///
/// A multi-word lead such as "containing", "with content", "with the following",
/// or "that says" (plus translations), carried as [`crate::seed::Slot::Prefix`]
/// forms by `file_write_content` in `data/seed/meanings-file-write.lino`. The
/// general change planner reads the literal before the slot through
/// [`crate::seed::Lexicon::role_word_forms`] and takes the text after it as the
/// payload. The bare words "content", "text", and "with" are deliberately absent
/// so a *read* request ("show me the contents of …") is never mistaken for a
/// write.
pub const ROLE_FILE_WRITE_CONTENT_LEAD: &str = "file_write_content_lead";
/// Semantic role: an adverb that qualifies *how faithfully* content must be
/// written rather than naming any of it (issue #905 §3).
///
/// Bare forms such as "exactly", "precisely", or "ровно" are carried by
/// `file_write_content_qualifier` in `data/seed/meanings-file-write.lino`. In
/// "…containing exactly: Hello World" the adverb sits between the content lead
/// and the payload, and slicing after the lead captured it as literal bytes, so
/// the verification command would have compared the file against the wrong
/// string. The qualifier is dropped only when a clause separator follows it, so
/// a payload that genuinely begins with the word survives untouched.
pub const ROLE_FILE_WRITE_CONTENT_QUALIFIER: &str = "file_write_content_qualifier";
/// Semantic role: an explicit promise that the following span is authoritative
/// literal file content, even when those bytes resemble another operation.
///
/// Forms such as "with exactly this content" (plus translations) are separate
/// from the broader [`ROLE_FILE_WRITE_CONTENT_LEAD`] set. The agentic planner
/// uses this narrower role to keep an edit-shaped payload such as "rename X to
/// Y" inside the requested new file rather than treating it as an instruction
/// to edit that not-yet-existing file (issue #708).
pub const ROLE_FILE_WRITE_AUTHORITATIVE_CONTENT_LEAD: &str =
    "file_write_authoritative_content_lead";
/// Semantic role: a reference to bytes produced by an explicitly requested
/// command rather than literal prose to write.
///
/// Forms such as "stdout" and "command output" (plus translations) are carried
/// by `file_write_command_output` in
/// `data/seed/meanings-file-write.lino`. The general change planner combines
/// this role with a seed-defined run verb, a quoted command, and a safe target
/// path. That structural frame lowers "run COMMAND and write its output to
/// FILE" to a shell redirect instead of writing the words "its output".
pub const ROLE_FILE_WRITE_COMMAND_OUTPUT_REFERENCE: &str = "file_write_command_output_reference";
/// Semantic role: the noun a request uses for the work product it is asking to
/// be produced, rather than for bytes it supplies (issue #1066).
///
/// Forms such as "… finding", "… result", "… evidence" (plus translations) are
/// carried as [`crate::seed::Slot::Suffix`] forms by
/// `file_write_deferred_content` in `data/seed/meanings-file-write.lino`, the
/// slot marking the modifiers a caller may put in front of the head noun
/// ("observable evidence", "final answer").
///
/// It is the composed-content sibling of
/// [`ROLE_FILE_WRITE_COMMAND_OUTPUT_REFERENCE`]: both name bytes that do not
/// exist yet, one produced by a command and one by the investigation the same
/// request asks for. "Save the answer to `out/e.md`" has the shape of a literal
/// write and supplies no literal, so the general change planner wrote the words
/// *the answer* into the file and the caller's question went unanswered. The
/// planner reads this role through [`crate::seed::Lexicon::role_word_forms`] to
/// decline that payload, which hands the request to
/// `agentic_coding::evidence_record` instead.
pub const ROLE_FILE_WRITE_DEFERRED_CONTENT_REFERENCE: &str =
    "file_write_deferred_content_reference";
/// Semantic role: a word that introduces or names the target file of a write
/// (issue #680).
///
/// A naming or positional introducer ("file", "called", "named", "at", "as",
/// "in", "inside", plus translations), carried by `file_write_target` in
/// `data/seed/meanings-file-write.lino`. The general change planner accepts a
/// file-looking token as the write target only when it directly follows one of
/// these cues (or a [`ROLE_FILE_WRITE_DESTINATION_CUE`]), so an incidental dotted
/// token is not treated as a path.
pub const ROLE_FILE_WRITE_TARGET_CUE: &str = "file_write_target_cue";
/// Semantic role: a directional word that routes written content into a file
/// (issue #680).
///
/// A destination preposition ("to", "into", "onto", plus translations), carried
/// by `file_write_destination` in `data/seed/meanings-file-write.lino`. The
/// general change planner reads these through
/// [`crate::seed::Lexicon::role_word_forms`] to recognise the
/// "write CONTENT to FILE" shape, where the content precedes the file: only a
/// destination cue (not a positional [`ROLE_FILE_WRITE_TARGET_CUE`]) licenses
/// taking the span before the file as the payload, which keeps
/// "make sense of the file X" out of the write path.
pub const ROLE_FILE_WRITE_DESTINATION_CUE: &str = "file_write_destination_cue";
/// A phrase adjacent to an explicitly named input path in a writing request.
pub const ROLE_FILE_WRITE_INPUT_PATH_CUE: &str = "file-write-input-path-cue";
/// Semantic role: a marker phrase that separates a harness preamble from the
/// objective the caller actually stated (issue #904).
///
/// A lead such as "Issue to solve:", "Task:", or "Request:" (plus
/// translations), carried as [`crate::seed::Slot::Prefix`] forms by
/// `request_objective` in `data/seed/meanings-agent-actions.lino`. Agent
/// harnesses prepend their own system-prompt preamble ("You are an AI issue
/// solver …") to the request, and the general change planner used to formalize
/// that whole blob — so the recorded `goal` was the preamble rather than the
/// objective. The planner now reads the objective as the span after this
/// documented delimiter, and falls back to the whole request when no delimiter
/// is present.
pub const ROLE_REQUEST_OBJECTIVE_LEAD: &str = "request_objective_lead";
/// Semantic role: a surface alias naming a runtime feature capability.
///
/// Carried by the sixteen `feature_capability_*` meanings (for `web_search`,
/// `diagnostics`, `agent_mode`, and so on), each lexicalising the multilingual
/// phrases that name one feature. The feature-capability handler walks every
/// meaning carrying this role in declaration order — declaration order is
/// detection priority — and through
/// [`crate::seed::Lexicon::first_role_match_in_languages_raw`] returns the first
/// whose forms (in the prompt's language or English) occur as a raw substring.
/// The matched meaning's slug, minus its `feature_capability_` prefix, keys the
/// response table. Read by the Rust feature-capability handler and its JS worker
/// mirror.
pub const ROLE_FEATURE_CAPABILITY_ALIAS: &str = "feature_capability_alias";
/// Semantic role: an interrogative cue that flags a capability question.
///
/// Carried by the `feature_capability_question` meaning, whose per-language
/// lexemes hold cues such as "can you", "можешь", "能", and "क्या". The handler
/// checks them through
/// [`crate::seed::Lexicon::mentions_role_in_languages_raw`] against the prompt's
/// own detected language (English prompts additionally accept a grammatical
/// "is/are … enabled/available" frame computed in code) before it looks for a
/// named feature. Read by the Rust feature-capability handler and its JS worker
/// mirror.
pub const ROLE_FEATURE_CAPABILITY_QUESTION: &str = "feature_capability_question";
/// Semantic role: the GitHub repository-hosting platform.
///
/// Carried by `github_repository_platform`, with localized surface forms for
/// GitHub. The GitHub repository-traffic handler composes this with repository,
/// traffic, and question roles so visitor-visibility prompts are recognized by
/// meaning rather than by a hardcoded sentence.
pub const ROLE_GITHUB_REPOSITORY_PLATFORM: &str = "github_repository_platform";
/// Semantic role: a repository noun or abbreviation.
///
/// Carried by `repository_reference`. The GitHub repository-traffic handler
/// requires this together with the GitHub platform and traffic roles to keep
/// generic website-traffic prompts out of the repository-specific answer path.
pub const ROLE_REPOSITORY_REFERENCE: &str = "repository_reference";
/// Semantic role: repository traffic and visitor signals.
///
/// Carried by `github_repository_traffic_signal`, covering views, visitors,
/// visits, clones, referrers, and localized stems. Read by the Rust handler and
/// JS worker mirror for issue #497.
pub const ROLE_GITHUB_REPOSITORY_TRAFFIC_SIGNAL: &str = "github_repository_traffic_signal";
/// Semantic role: interrogative frames for GitHub traffic visibility.
///
/// Carried by `github_repository_traffic_question`, with prompts such as
/// "can I know", "who visited", "можно ли", "क्या", and "能知道". The handler
/// uses this as the question dimension of the platform∧repository∧traffic
/// recognition.
pub const ROLE_GITHUB_REPOSITORY_TRAFFIC_QUESTION: &str = "github_repository_traffic_question";
/// Semantic role: an action frame asking the assistant to perform arithmetic.
///
/// Carried by the `feature_action_arithmetic` meaning. When a capability
/// question also opens with one of these English frames ("can you calculate",
/// "can you compute"), reconstructed as a space-padded prefix, the handler steps
/// aside so the arithmetic solver answers instead of reporting availability.
/// Only the English frames drive the gate; the other languages stay in the seed
/// for self-description. Read by the Rust feature-capability handler and its JS
/// worker mirror.
pub const ROLE_FEATURE_ACTION_ARITHMETIC: &str = "feature_action_arithmetic";

/// A follow-up asks for the complete retained tool result rather than its summary.
pub const ROLE_TOOL_RESULT_DETAIL_REQUEST: &str = "tool_result_detail_request";
/// A follow-up asks for a URL retained in a prior tool result.
pub const ROLE_TOOL_RESULT_URL_REQUEST: &str = "tool_result_url_request";
/// A follow-up asks for a numbered line retained in a prior tool result.
pub const ROLE_TOOL_RESULT_LINE_REQUEST: &str = "tool_result_line_request";
/// A follow-up refers to the first retained item.
pub const ROLE_TOOL_RESULT_FIRST_REFERENCE: &str = "tool_result_first_reference";
/// A follow-up refers to the second retained item.
pub const ROLE_TOOL_RESULT_SECOND_REFERENCE: &str = "tool_result_second_reference";
/// Semantic role: an action frame asking the assistant to perform a planning task.
///
/// Carried by the `feature_action_planning` meaning. When a capability question
/// also contains one of these English frames ("can you summarize", "can you
/// brainstorm", "can you roleplay"), reconstructed as a space-padded token, the
/// handler steps aside so the primary planning handler answers. Only the English
/// frames drive the gate; the other languages stay in the seed for
/// self-description. Read by the Rust feature-capability handler and its JS
/// worker mirror.
pub const ROLE_FEATURE_ACTION_PLANNING: &str = "feature_action_planning";
/// Semantic role: the proper noun naming the Playwright automation tool.
///
/// Carried by the `playwright` meaning. The playwright-script handler asks
/// whether the tool is named by checking this role through
/// [`crate::seed::Lexicon::mentions_role_raw`] (a raw substring across every
/// language), so the proper noun and its common 'playright' misspelling live in
/// the data. The misspelling form carries an `action` naming the canonical
/// spelling; the handler walks [`crate::seed::Lexicon::role_word_forms`] for a
/// form whose action is set and occurs in the prompt to report the spelling
/// correction — the typo and its fix are data, not literals in the code. Read by
/// the Rust playwright-script handler and its JS worker mirror.
pub const ROLE_PLAYWRIGHT_TOOL_NAME: &str = "playwright_tool_name";
/// Semantic role: a cue that a Playwright prompt is requesting a script.
///
/// Carried by the `playwright_script_request_cue` meaning, whose per-language
/// lexemes hold the artifact nouns (script, test, spec, code) and authoring
/// frames (write, create, generate, make, build, can you, could you, and their
/// other-language equivalents). The playwright-script handler routes only when a
/// `playwright_tool_name` and one of these cues both occur, each checked through
/// [`crate::seed::Lexicon::mentions_role_raw`]. Read by the Rust playwright-script
/// handler and its JS worker mirror.
pub const ROLE_PLAYWRIGHT_SCRIPT_CUE: &str = "playwright_script_cue";
/// Semantic role: a strong trigger requesting a comparison table.
///
/// Carried by the `compare` meaning, whose lexemes hold the phrase 'comparison
/// table' and the verbs 'compare'/'comparing' (and their translations). The
/// research comparison-table handler opens when this role is mentioned
/// token-bounded via [`crate::seed::Lexicon::mentions_role`]; a match alone
/// satisfies the gate. Read by the Rust research-table handler and its JS worker
/// mirror.
pub const ROLE_COMPARISON_TABLE_TRIGGER: &str = "comparison_table_trigger";
/// Semantic role: the bare 'table' noun — the weak arm of the comparison gate.
///
/// Carried by the `table` meaning. On its own a table noun is too weak to open
/// the comparison-table handler; it counts only when it co-occurs with a
/// `comparison_difference_cue`, both checked token-bounded through
/// [`crate::seed::Lexicon::mentions_role`]. Read by the Rust research-table
/// handler and its JS worker mirror.
pub const ROLE_COMPARISON_TABLE_NOUN: &str = "comparison_table_noun";
/// Semantic role: a 'differences' cue — the partner of the bare table noun.
///
/// Carried by the `differences` meaning. When a `comparison_table_noun` and this
/// cue both occur (each checked token-bounded via
/// [`crate::seed::Lexicon::mentions_role`]) the weak arm of the comparison-table
/// gate opens. Read by the Rust research-table handler and its JS worker mirror.
pub const ROLE_COMPARISON_DIFFERENCE_CUE: &str = "comparison_difference_cue";
/// Semantic role: a signal that an earlier turn was a research request.
///
/// Carried by the `research_prompt_signal` meaning, mixing prefix surfaces
/// (`search …`, `find information …`, `look up information …` — matched when the
/// prompt starts with the literal before the `…` slot) and bare markers (`search
/// for information`, `web search`, `research` — matched token-bounded). The
/// research comparison-table handler reuses the prior research prompt for its
/// topics, reading the bare markers through
/// [`crate::seed::Lexicon::mentions_role`] and the prefix surfaces through
/// [`crate::seed::Lexicon::role_word_forms`] filtered to [`crate::seed::Slot::Prefix`]
/// then matched against the prompt with `starts_with`. Read by the Rust
/// research-table handler and its JS worker mirror.
pub const ROLE_RESEARCH_PROMPT_SIGNAL: &str = "research_prompt_signal";
/// Semantic role: a comparison-table column criterion.
///
/// Carried by the four criterion meanings `key_differences`, `use_cases`,
/// `advantages`, and `disadvantages`, in that declaration order — declaration
/// order is column order. The research comparison-table handler walks the
/// meanings carrying this role through
/// [`crate::seed::Lexicon::meanings_with_role`] and, for each text fragment, adds
/// the criterion when any of its surface words occurs as a raw substring; the
/// matched meaning's slug keys the column. The English triggers (including the
/// space-guarded `pro ` and ` con `) live in the data. Read by the Rust
/// research-table handler and its JS worker mirror.
pub const ROLE_RESEARCH_CRITERION: &str = "research_criterion";
/// Semantic role: a cue that classifies a prose sentence during summarization.
///
/// Carried by the seven `summary_kind_*` leaf meanings (`summary_kind_install`,
/// `summary_kind_example`, `summary_kind_language`, `summary_kind_stars`,
/// `summary_kind_purpose`, `summary_kind_use_case`, `summary_kind_feature`) in
/// that declaration order, each a kind of the structural `summary_statement_kind`
/// genus. The project summarizer walks the meanings carrying this role through
/// [`crate::seed::Lexicon::meanings_with_role`] and classifies a lowercased
/// sentence as the first meaning whose surface fragments occur in it as a raw
/// substring, mapping the matched slug to a `StatementKind`; the `language` kind
/// additionally requires at most twelve whitespace words. Read only by the Rust
/// summarization classifier (there is no JS worker mirror of that pipeline).
pub const ROLE_SUMMARY_CLASSIFICATION_CUE: &str = "summary_classification_cue";
/// Semantic role: a word that carries no content in a statement signature.
///
/// Articles, prepositions, copulas and coordinators — the words that differ
/// between two phrasings of the same fact. Carried by `statement_function_word`
/// in `data/seed/meanings-statement-merge.lino`, with surfaces for en/ru/hi/zh.
/// The statement-level deduplicator of issue #844 reads them through
/// [`crate::seed::Lexicon::words_for_role`] and drops matching *whole tokens*
/// (never substrings, so "a" cannot hollow out "parser") before hashing a
/// statement into its merge signature. Quantifiers are deliberately absent from
/// the data: dropping "all"/"some" would merge "all tests pass" with "some tests
/// pass". Read only by the Rust summarization deduplicator.
pub const ROLE_STATEMENT_FUNCTION_WORD: &str = "statement_function_word";
/// Semantic role: a word that flips the polarity of a statement.
///
/// Syntactic negation only ("not", "never", "without", "не", "नहीं", "不", …),
/// carried by `statement_negation_cue` in
/// `data/seed/meanings-statement-merge.lino`. The deduplicator removes matching
/// whole tokens from a statement's terms and records the removal as
/// `Polarity::Denied`, so "the parser is fast" and "the parser is not fast"
/// reach the *same* signature with opposite signs and are reported as a
/// contradiction rather than merged. Semantic near-misses ("fails", "false")
/// stay out of the data: those belong to a statement's content, not its sign.
/// Read only by the Rust summarization deduplicator.
pub const ROLE_STATEMENT_NEGATION_CUE: &str = "statement_negation_cue";
/// Semantic role: a surface that names one coding-catalog target language.
///
/// Carried by the ten `program_language_<slug>` leaf meanings (rust, python,
/// javascript, typescript, go, c, cpp, java, csharp, ruby), each a kind of the
/// structural `program_language` genus and, where a canonical concept exists,
/// also `defined_by` it (`program_language_rust` → `language_rust`, …). The
/// coding catalog's `program_language_by_alias` walks `PROGRAM_LANGUAGES` in
/// priority order and, for each, reads the surfaces of the meaning named
/// `program_language_<slug>` through [`crate::seed::Lexicon::meaning`], matching
/// a prompt token against them; the inline alias list it replaced is gone. A
/// coverage guard asserts every catalog language slug owns a meaning carrying
/// this role. Read by the Rust catalog matcher and its JS worker mirror
/// (`programLanguageFromPrompt`).
pub const ROLE_PROGRAM_LANGUAGE_ALIAS: &str = "program_language_alias";
/// Semantic role: a surface that names one coding-catalog target task.
///
/// Carried by the eleven `program_task_<slug>` leaf meanings (`hello_world`,
/// `count_to_three`, `list_files`, `list_files_arg`, `list_files_reverse_sort`,
/// `list_files_arg_reverse_sort`, `fizzbuzz`, `factorial`, `reverse_string`,
/// `sum_to_ten`, `fibonacci`), each a kind of the structural `program_task` genus
/// and, where a canonical archetype exists, also `defined_by` it
/// (`program_task_hello_world` → `hello_world`). The catalog's
/// `program_task_by_alias` walks `PROGRAM_TASKS` in priority order and, for
/// each, reads the surfaces of the meaning named `program_task_<slug>` through
/// [`crate::seed::Lexicon::meaning`], matching a prompt phrase against them; the
/// inline alias list it replaced is gone. A coverage guard asserts every catalog
/// task slug owns a meaning carrying this role. Read by the Rust catalog matcher
/// and its JS worker mirror (`programTaskFromPrompt`).
pub const ROLE_PROGRAM_TASK_ALIAS: &str = "program_task_alias";
/// Semantic role: a surface that names one Wikidata item (entity or class).
///
/// Carried by the nine `wikidata_item_<slug>` meanings in
/// `data/seed/meanings-wikidata.lino` (`apple`, `fruit`, `sorting_algorithm`,
/// `water`, `bread`, `carrot`, `wikidata`, `wikipedia`, `wiktionary`). Each such
/// meaning records the language-independent Wikidata Q-id in its `wikidata`
/// field and lists every multilingual surface that resolves to it. The
/// formalization item-anchor resolver
/// ([`crate::translation::formalization`]) walks the meanings carrying this role
/// through [`crate::seed::Lexicon::meanings_with_role`], reading the Q-id and the
/// canonical English label rather than the former hardcoded `ITEM_LABELS`
/// table. A coverage guard asserts the table the resolver used to embed is fully
/// reproduced by these meanings.
pub const ROLE_WIKIDATA_ENTITY_ANCHOR: &str = "wikidata_entity_anchor";
/// Semantic role: a surface that names one Wikidata binary-relation property.
///
/// Carried by the seven `wikidata_property_<slug>` meanings in
/// `data/seed/meanings-wikidata.lino` that drive subject-predicate-object
/// extraction (`subclass_of`, `instance_of`, `part_of`, `has_part`, `capital`,
/// `named_after`, `item_for_this_sense`). Each records the language-independent
/// Wikidata P-id in its `wikidata` field and lists every multilingual phrase
/// that signals the relation; the canonical English label is the first English
/// word. The binary-relation parser
/// ([`crate::translation::formalization`]) iterates the meanings carrying this
/// role in declaration order through [`crate::seed::Lexicon::meanings_with_role`]
/// instead of the former hardcoded `PROPERTY_PATTERNS` slice. A word form whose
/// `action` names another property meaning (for example `is a` →
/// `wikidata_property_subclass_of`) declares the ambiguous alternative the parser
/// offers alongside the primary reading.
pub const ROLE_BINARY_RELATION_PROPERTY: &str = "binary_relation_property";
/// Semantic role: the Wikidata property a translation action prompt resolves to.
///
/// Carried by the single `wikidata_property_translation` meaning in
/// `data/seed/meanings-wikidata.lino`, which records Wikidata property P5972 and
/// its multilingual surfaces. The translation branch of the formalizer
/// ([`crate::translation::formalization`]) reads the lone meaning carrying this
/// role through [`crate::seed::Lexicon::meanings_with_role`] to anchor the
/// predicate, replacing the former hardcoded `translation_predicate` lookup keyed
/// on the literal id `P5972`. Kept distinct from
/// [`ROLE_BINARY_RELATION_PROPERTY`] because the binary-relation parser skips the
/// translation property, which is handled by its own action branch.
pub const ROLE_TRANSLATION_PROPERTY: &str = "translation_property";
/// Semantic role: a verb that asks for a document to be *composed* rather than
/// for bytes to be written (issue #1066).
///
/// *Produce*, *compose*, *draft*, *assemble*, *prepare* and their multilingual
/// equivalents, carried by `document_composition_action` in
/// `data/seed/meanings-note-composition.lino`. Deliberately excludes *write*,
/// which is already a [`ROLE_FILE_WRITE_ACTION_CUE`] surface: a request that says
/// *write* has named the act of putting bytes somewhere, and the literal-write
/// parser owns that reading.
pub const ROLE_DOCUMENT_COMPOSITION_ACTION: &str = "document_composition_action";
/// Semantic role: the noun naming a document whose content is described rather
/// than supplied (issue #1066).
///
/// *Note*, *report*, *summary*, *memo*, *brief* and their multilingual
/// equivalents, carried by `composed_document_kind` in
/// `data/seed/meanings-note-composition.lino`. Read together with
/// [`ROLE_DOCUMENT_COMPOSITION_ACTION`] and [`ROLE_FILE_WRITE_CONTENT_LEAD`]: the
/// three of them are what tell "produce a note containing the tree level and the
/// node outcomes" -- a specification of what a document has to cover -- from
/// "create `list.txt` containing apples, bananas and cherries", where the words
/// after the lead are the file.
pub const ROLE_COMPOSED_DOCUMENT_KIND: &str = "composed_document_kind";

/// Semantic role: a turn that is only a continuation cue inside an agentic
/// session.
///
/// `@link-assistant/agent` sends "Continue if you have next steps" after a tool
/// result and after compaction; other harnesses and people write "continue",
/// "go on", "продолжай", "जारी रखें", "继续". The surfaces are whole normalized
/// prompts, compared for equality by the agentic planner, never as substrings:
/// a request that merely contains the word keeps its own meaning. A turn that
/// matches resumes the task already established in the session and opens no
/// route of its own -- eight ladder leaves ended in web searches for the words
/// "continue" and "next step" before this role existed (issue #1095). Carried
/// by `agentic_continuation_cue` in `data/seed/meanings-conversation.lino`.
pub const ROLE_AGENTIC_CONTINUATION_CUE: &str = "agentic_continuation_cue";
