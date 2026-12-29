//! Replay reasoning, contextual follow-ups, debug sessions and sourced web
//! requests without compiling the monolithic unit target. Existing test modules
//! are included intact.

// Keep every chat-surface case in the focused replay after test extraction.
#[path = "specification/behavior_rules.rs"]
mod behavior_rules;
#[path = "specification/chat_surface.rs"]
mod chat_surface;

#[path = "specification/benchmarks.rs"]
mod benchmarks;
#[path = "specification/debug_session.rs"]
mod debug_session;
#[path = "specification/event_source_origin.rs"]
mod event_source_origin;
#[path = "issue_1173_fallback_executes_search.rs"]
mod external_search_fallback;
#[path = "specification/formalization.rs"]
mod formalization;
#[path = "specification/pronoun_topic_follow_up.rs"]
mod pronoun_topic_follow_up;
#[path = "specification/reasoning_loop.rs"]
mod reasoning_loop;

#[path = "page_formalization_route.rs"]
mod page_formalization_route;
mod web_requests;

#[path = "seed/issue_1172_live_fact_answer.rs"]
mod live_fact_answer;

#[path = "issue_498_google_trends.rs"]
mod google_trends;
use google_trends as issue_498_google_trends;
mod issue_701_learning_adoption;

// The concept-lookup cases replay in a network-denied child process.
#[path = "solver/issue_1138_self_use_concept_lookup.rs"]
mod concept_lookup_self_use;
#[allow(dead_code)]
mod offline_replay;
#[path = "specification/reasoning_paths_procedures.rs"]
mod procedures;
#[path = "issue_1138_retrieval_method.rs"]
mod retrieval_method;

#[path = "agentic-coding/issue_498_google_trends_catalog.rs"]
mod google_trends_catalog;
#[path = "specification/unknown_reasoning.rs"]
mod unknown_reasoning;

#[path = "offline_instruction_research.rs"]
mod offline_instruction_research;

#[path = "../../src/agentic_coding/work_item_steps.rs"]
pub mod canonical_work_item_steps;
mod issue_1133_hive_mind_three_runs;
#[path = "../fixtures/observed-plan-tools.rs"]
pub mod observed_plan_tools;
#[path = "issue_1066_ladder_capability/tool_workspace.rs"]
mod tool_workspace;

#[path = "hive_delivery_prerequisites.rs"]
mod hive_delivery_prerequisites;
#[path = "issue_1157_idempotent_commit.rs"]
mod issue_1157_idempotent_commit;
#[path = "issue_1158_pull_request_steps.rs"]
mod issue_1158_pull_request_steps;
#[path = "issue_1160_regular_prompt.rs"]
mod issue_1160_regular_prompt;
#[path = "../fixtures/hive-mind/offline_delivery.rs"]
mod offline_delivery;

#[path = "issue_896_component_boundaries.rs"]
mod component_boundaries;

// Repository definition answers must follow current source after helper extractions.
#[path = "issue_1180_repository_qa.rs"]
mod issue_1180_repository_qa;

// Preserve all original documentation publisher and routing controls in focused CI.
#[path = "issue_1101_documentation_question_parity.rs"]
mod issue_1101_documentation_question_parity;

#[path = "issue_1580_question_boundaries.rs"]
mod issue_1580_question_boundaries;

// Issue #1639: a bare duration ("2 years") stays a unit conversion, not a
// concept lookup; this regression ran only in the main-only full shards.
#[path = "issue_1588_intent_spans.rs"]
mod issue_1588_intent_spans;

mod solver {
    mod issue_1175_routing_probes;
}
#[path = "specification/capabilities.rs"]
mod capabilities;
#[path = "specification/project_lookups.rs"]
mod project_lookups;
#[path = "specification/response_language_followup.rs"]
mod response_language_followup;
