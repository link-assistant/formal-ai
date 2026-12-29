//! Tests grouped by agentic coding module evidence.
mod host_workspace_creation_path;
mod issue_1328_bounded_retries;
mod issue_1438_literal_artifact;

#[path = "agentic_backend_actions.rs"]
mod agentic_backend_actions;
#[path = "agentic_general_planner.rs"]
mod agentic_general_planner;
#[path = "agentic_surfaces.rs"]
mod agentic_surfaces;
#[path = "capability_first_tool_routing.rs"]
mod capability_first_tool_routing;
#[path = "codex_patch_writes.rs"]
mod codex_patch_writes;
#[path = "file_creation_writes.rs"]
mod file_creation_writes;
#[path = "file_read_tool_calls.rs"]
mod file_read_tool_calls;
#[path = "issue_1021_verified_move.rs"]
mod issue_1021_verified_move;
#[path = "issue_1069_ladder_change_tasks.rs"]
mod issue_1069_ladder_change_tasks;
#[path = "issue_1069_structural_edit.rs"]
mod issue_1069_structural_edit;
#[path = "issue_1085_link_edit_rules.rs"]
mod issue_1085_link_edit_rules;
#[path = "issue_1085_requirement_resolution.rs"]
mod issue_1085_requirement_resolution;
#[path = "issue_1096_edit_is_not_generation.rs"]
mod issue_1096_edit_is_not_generation;
#[path = "issue_1099_multiple_obligations.rs"]
mod issue_1099_multiple_obligations;
#[path = "issue_1131_member_insertion_guard.rs"]
mod issue_1131_member_insertion_guard;
#[path = "issue_1133_browser_is_not_a_fetch_tool.rs"]
mod issue_1133_browser_is_not_a_fetch_tool;
#[path = "issue_1136_mcp_search_precedence.rs"]
mod issue_1136_mcp_search_precedence;
#[path = "issue_1138_translate_agent_tool.rs"]
mod issue_1138_translate_agent_tool;
#[path = "issue_1154_progress_arguments.rs"]
mod issue_1154_progress_arguments;
#[path = "issue_1155_read_validation.rs"]
mod issue_1155_read_validation;
#[path = "issue_1185_error_repair_loop.rs"]
mod issue_1185_error_repair_loop;
#[path = "issue_1185_repair_apply.rs"]
mod issue_1185_repair_apply;
#[path = "issue_498_google_trends_catalog.rs"]
mod issue_498_google_trends_catalog;
#[path = "issue_498_google_trends_learning.rs"]
mod issue_498_google_trends_learning;
#[path = "issue_527_question_catalog.rs"]
mod issue_527_question_catalog;
#[path = "issue_538_agentic.rs"]
mod issue_538_agentic;
#[path = "issue_540_agent_cli.rs"]
mod issue_540_agent_cli;
#[path = "issue_558_change_request.rs"]
mod issue_558_change_request;
#[path = "issue_558_learning_ledger.rs"]
mod issue_558_learning_ledger;
#[path = "issue_558_rebuild_plan.rs"]
mod issue_558_rebuild_plan;
#[path = "issue_558_repair_strategy.rs"]
mod issue_558_repair_strategy;
#[path = "issue_558_self_explanation.rs"]
mod issue_558_self_explanation;
#[path = "issue_558_self_healing.rs"]
mod issue_558_self_healing;
#[path = "issue_558_source_links.rs"]
mod issue_558_source_links;
#[path = "issue_657_self_hosting_learning.rs"]
mod issue_657_self_hosting_learning;
#[path = "issue_659_hardcoded_language_learning.rs"]
mod issue_659_hardcoded_language_learning;
#[path = "issue_660_lexeme_import_learning.rs"]
mod issue_660_lexeme_import_learning;
#[path = "issue_661_agentic_statement_audit.rs"]
mod issue_661_agentic_statement_audit;
#[path = "issue_663_handler_precedence_learning.rs"]
mod issue_663_handler_precedence_learning;
#[path = "issue_686_agent_cli.rs"]
mod issue_686_agent_cli;
#[path = "issue_698_external_benchmark_learning.rs"]
mod issue_698_external_benchmark_learning;
#[path = "issue_712_routing_learning.rs"]
mod issue_712_routing_learning;
#[path = "issue_715_code_rewrite_learning.rs"]
mod issue_715_code_rewrite_learning;
#[path = "issue_716_agentic_execution.rs"]
mod issue_716_agentic_execution;
#[path = "issue_716_execution_learning.rs"]
mod issue_716_execution_learning;
#[path = "issue_749_shell_routing.rs"]
mod issue_749_shell_routing;
#[path = "issue_848_coding_ladder.rs"]
mod issue_848_coding_ladder;
#[path = "issue_870_routing.rs"]
mod issue_870_routing;
#[path = "issue_996_markdown.rs"]
mod issue_996_markdown;
#[path = "location_and_edit_routing.rs"]
mod location_and_edit_routing;
#[path = "agentic_coding.rs"]
mod planning_routes;
#[path = "proactive_failure_reports.rs"]
mod proactive_failure_reports;
#[path = "pull_request_1188_addition_guard.rs"]
mod pull_request_1188_addition_guard;
#[path = "pull_request_1188_cifix.rs"]
mod pull_request_1188_cifix;
#[path = "pull_request_1188_cifix2.rs"]
mod pull_request_1188_cifix2;
#[path = "pull_request_1188_edit_composer_gaps.rs"]
mod pull_request_1188_edit_composer_gaps;
#[path = "pull_request_1188_module_function.rs"]
mod pull_request_1188_module_function;
#[path = "pull_request_1188_quoted_path_payload.rs"]
mod pull_request_1188_quoted_path_payload;
#[path = "pull_request_1188_requirement_extraction.rs"]
mod pull_request_1188_requirement_extraction;
#[path = "pull_request_1188_subagent_folder.rs"]
mod pull_request_1188_subagent_folder;
#[path = "recipe_evidence.rs"]
mod recipe_evidence;
#[path = "report_context_collection.rs"]
mod report_context_collection;
#[path = "self_coding.rs"]
mod self_coding;
#[path = "system_diagrams.rs"]
mod system_diagrams;
#[path = "work_item_planning.rs"]
mod work_item_planning;

#[path = "final_result_contracts.rs"]
mod final_result_contracts;

#[path = "module_function_signature_vectors.rs"]
mod module_function_signature_vectors;

#[path = "coding_research_kernel.rs"]
mod coding_research_kernel;

#[path = "comparison_boundary.rs"]
mod comparison_boundary;

#[path = "coding_research_production.rs"]
mod coding_research_production;

#[path = "source_cst_transform.rs"]
mod source_cst_transform;

#[path = "semantic_source_preflight.rs"]
mod semantic_source_preflight;

#[path = "source_unary_consolidation.rs"]
mod source_unary_consolidation;

#[path = "literal_content_boundary.rs"]
mod literal_content_boundary;

#[path = "issue_1558_reference_resolution.rs"]
mod issue_1558_reference_resolution;
#[path = "issue_1562_cited_programs.rs"]
mod issue_1562_cited_programs;
#[path = "issue_1666_reproduction.rs"]
mod issue_1666_reproduction;
#[path = "issue_1668_declared_module.rs"]
mod issue_1668_declared_module;
#[path = "issue_1668_markdown_headings.rs"]
mod issue_1668_markdown_headings;
#[path = "issue_1668_readable_url.rs"]
mod issue_1668_readable_url;
#[path = "issue_1668_report_signed_out.rs"]
mod issue_1668_report_signed_out;
#[path = "issue_1668_reported_learning.rs"]
mod issue_1668_reported_learning;
#[path = "issue_1668_session_capture.rs"]
mod issue_1668_session_capture;
#[path = "work_item_report_outcome.rs"]
mod work_item_report_outcome;

#[path = "work_item_leads.rs"]
mod work_item_leads;
