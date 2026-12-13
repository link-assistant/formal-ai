// Every module and re-export of the agentic-coding capability.
//
// Issue #991: this list is `merge=union` (see `data/meta/merge-conflict-policy.lino`),
// so two branches that each add a capability produce a superset instead of a
// conflict. It lives apart from `mod.rs` because a union is only safe for a file
// whose every line is a list entry -- a union of two logic edits can compile and
// still be wrong. Regenerate with
// `rust-script scripts/normalize-ordered-lists.rs --write`.

pub mod algorithm_learning;
pub mod append_contract;
pub mod associative_learning;
mod capability_router;
pub mod change_request;
mod ci_workflow;
mod code_artifact;
pub mod code_rewrite_learning;
mod code_task;
pub mod coding_research;
pub mod coding_research_observation;
pub(crate) mod command_reroute;
mod comparison;
pub mod comparison_boundary;
pub mod comparison_boundary_generated;
pub mod compound_task;
mod contents_source;
mod conversation_recall;
pub mod corpus;
pub mod diagram;
mod directory_listing;
mod document_recipe;
mod documentation_acceptance;
mod destructive_command_guard;
pub mod dreaming_audit;
pub mod driver;
mod edit_scope;
mod evidence_record;
pub mod execution_learning;
pub mod explain;
pub mod external_benchmark_learning;
mod file_command_contract;
pub(crate) mod file_path_shape;
mod file_read;
mod file_summary;
mod final_result;
mod formalization_recipe;
pub mod formalize;
mod function_expectation;
mod general_execution;
pub mod general_planner;
mod git_commit;
mod git_push_recovery;
pub mod google_trends_catalog;
pub mod google_trends_learning;
mod harness_envelope;
pub mod installed_source_commands;
mod intent_router;
pub mod learning_report;
pub mod ledger;
pub(crate) mod lexicon;
mod line_range_move;
mod line_removal;
pub mod link_edit_rules;
mod literal_addition;
mod literal_write_guard;
mod local_search;
mod manifest_documentation;
mod markdown_section;
pub mod meaning_detail;
mod module_exports;
pub mod module_function;
pub mod mutating_action;
pub(crate) mod narration;
pub(crate) mod normalization_cache;
mod note_composition;
mod numbered_source_requirements;
mod observed_documentation;
mod observed_source_usage;
pub mod planner;
mod positional_edit;
mod prerequisite_recovery;
pub mod procedure;
mod progress;
mod qualified_tool_observation;
pub mod question_catalog;
mod quote_nesting;
pub mod rebuild_plan;
mod recipe_artifact_inventory;
mod recipe_resume;
pub mod repair_apply;
mod repair_input;
pub mod repair_loop;
pub mod repair_strategy;
pub mod repetition_guard;
mod replace_list;
mod report_issue;
mod repository_documentation;
mod request_sequence;
pub mod requirement_extraction;
pub mod requirement_resolution;
pub mod restart_feedback;
pub mod routing_learning;
pub mod rust_constant_rename;
pub mod self_ast;
pub mod self_heal;
pub mod semantic_source_preflight;
mod shell_command;
mod shell_command_policy;
mod shell_file_fallback;
pub mod source_cst_transform;
mod source_dictionary_binding;
mod source_documentation;
mod source_import_binding;
mod source_lexical_policy;
pub mod source_links;
mod source_maintenance;
mod source_maintenance_observation;
mod source_manifest_facts;
mod source_model;
mod source_repair;
mod source_synthesis;
pub mod source_unary_consolidation;
mod spelling;
mod stated_request;
pub mod statement_audit;
mod structured_document;
pub(crate) mod structured_edit;
pub mod system_diagram;
pub mod task_acceptance;
pub mod task_condition;
pub mod task_obligations;
mod task_structure;
mod test_assertion;
mod test_file_runner;
pub mod tool_result;
pub mod transcript_evidence;
mod web_research;
mod wording;
mod work_item_attachments;
mod work_item_boundary_candidate;
pub mod work_item_citations;
mod work_item_evidence;
mod work_item_file_io;
pub mod work_item_leads;
pub mod work_item_page;
mod work_item_references;
pub mod work_item_report;
mod work_item_requirements;
mod work_item_steps;
pub mod worker_pool;
mod workspace_change;
mod workspace_computed_change;
mod workspace_discovery;
mod workspace_inspection;
mod workspace_line_operation;
mod workspace_search;
mod workspace_setting;
mod write_request;

pub use associative_learning::{
    ASSOCIATIVE_LEARNING_PATH, ASSOCIATIVE_LEARNING_TASK, is_associative_learning_task,
};
pub use change_request::{CHANGE_PATH, is_change_request_task};
pub use ci_workflow::render_with as render_ci_workflow;
pub use code_rewrite_learning::{
    CODE_REWRITE_LEARNING_PATH, CODE_REWRITE_LEARNING_TASK, is_code_rewrite_learning_task,
};
pub use command_reroute::plan_symbolic_command_reroute;
pub use diagram::{DIAGRAM_PATH, DIAGRAM_TASK, is_diagram_task};
pub use dreaming_audit::{DREAMING_AUDIT_PATH, DREAMING_AUDIT_TASK, is_dreaming_audit_task};
pub use driver::{
    CORE_RECIPE_TOOLS, DRIVER_TOOLS, DriverOutcome, DriverToolStep, run_agentic_task,
    run_agentic_task_in, run_agentic_task_with_source_fetch, run_agentic_task_with_tools,
    run_agentic_task_with_tools_and_source_fetch,
};
pub use execution_learning::{
    EXECUTION_LEARNING_PATH, EXECUTION_LEARNING_TASK, is_execution_learning_task,
};
pub use explain::{EXPLAIN_PATH, EXPLAIN_TASK, is_explain_task};
pub use external_benchmark_learning::EXTERNAL_BENCHMARK_LEARNING_PATH;
pub(crate) use file_read::supplied_file_answer;
pub use formalize::{
    FISHERMAN_DOC_ID, FormalizationSummary, FormalizedKnowledgeBase, PRIMITIVE_KINDS,
    coverage_line, formalize_text_to_links,
};
pub use google_trends_catalog::{
    GOOGLE_TRENDS_CATALOG_PATH, GOOGLE_TRENDS_CATALOG_TASK, is_google_trends_catalog_task,
};
pub use google_trends_learning::{
    GOOGLE_TRENDS_LEARNING_PATH, GOOGLE_TRENDS_LEARNING_TASK, is_google_trends_learning_task,
};
pub use learning_report::context_hierarchy_learning::{
    CONTEXT_HIERARCHY_LEARNING_PATH, CONTEXT_HIERARCHY_LEARNING_TASK,
    is_context_hierarchy_learning_task,
};
pub use learning_report::handler_precedence_learning::{
    HANDLER_PRECEDENCE_LEARNING_PATH, HANDLER_PRECEDENCE_LEARNING_TASK,
    is_handler_precedence_learning_task,
};
pub use learning_report::hardcoded_language_learning::{
    HARDCODED_LANGUAGE_LEARNING_PATH, HARDCODED_LANGUAGE_LEARNING_TASK,
    is_hardcoded_language_learning_task,
};
pub use learning_report::lexeme_import_learning::{
    LEXEME_IMPORT_LEARNING_PATH, LEXEME_IMPORT_LEARNING_TASK, is_lexeme_import_learning_task,
};
pub use learning_report::search_fusion_learning::{
    SEARCH_FUSION_LEARNING_PATH, SEARCH_FUSION_LEARNING_TASK, is_search_fusion_learning_task,
};
pub use learning_report::self_hosting_learning::{
    SELF_HOSTING_LEARNING_PATH, SELF_HOSTING_LEARNING_TASK, is_self_hosting_learning_task,
};
pub use learning_report::{LearningReport, REPORTS};
pub use ledger::{LEDGER_PATH, is_ledger_task};
pub use link_edit_rules::{
    LinkEditError, LinkEditReport, LinkEditRule, RuleDocument, RuleShape, apply_link_edit,
    insert_members_via_links, parse_rule_document, rule_shapes,
};
pub use meaning_detail::{concept_for_task, enrich_block, is_meaning_detail_task};
pub use planner::{AgenticPlan, KB_PATH, PlannedToolCall, plan_chat_step, publication_url};
pub use procedure::{COMPILED_PROCEDURE_PATH, compile_task as compile_procedure_task};
pub use progress::owned_creation_readback_command;
pub use question_catalog::{
    QUESTION_CATALOG_PATH, QUESTION_CATALOG_TASK, is_question_catalog_task,
};
pub use rebuild_plan::{REBUILD_PATH, is_rebuild_task};
pub use repair_strategy::{REPAIR_STRATEGY_PATH, is_repair_strategy_task};
pub(crate) use report_issue::{issue_form_for_prompt, plan_text_report_flow};
pub use requirement_resolution::{RequirementTarget, resolve_in, resolve_requirement_target};
pub use routing_learning::{
    ROUTING_LEARNING_PATH, ROUTING_LEARNING_TASK, is_routing_learning_task,
};
pub use self_ast::{AST_PATH, ast_census, ast_task, is_self_ast_task, render_ast_document};
pub use self_heal::{SELF_HEAL_PATH, is_self_heal_task};
pub(crate) use shell_command::semantic_shell_command_for_task;
pub(crate) use shell_command::shell_command_for_task as repository_shell_command;
pub(crate) use shell_command_policy::{
    is_prose_word as repository_prose_word,
    named_shell_command_in_sentence as repository_named_command,
};
pub use source_links::{SOURCE_LINKS_PATH, SOURCE_LINKS_TASK, is_source_links_task};
pub use statement_audit::{STATEMENT_AUDIT_COMMAND, STATEMENT_AUDIT_PATH, is_statement_audit_task};
pub(crate) use web_research::{plan_unverified_procedure_research, researching_procedure};
pub(crate) use workspace_inspection::asks_about_the_workspace as repository_inspection;
