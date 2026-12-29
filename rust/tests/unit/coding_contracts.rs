//! Replay the complete typed composition and search contracts in the focused lane.

mod coding_discovery {
    mod composition;
    mod composition_search;
    mod fragment_catalog;
    mod oeis;
    mod structural_composition;
}

// Preserve the existing planner and transport fixtures in the hosted coding lane.
#[path = "agentic-coding/agentic_general_planner.rs"]
mod agentic_general_planner;
#[path = "../fixtures/observed-plan-tools.rs"]
mod observed_plan_tools;
#[path = "issue_1066_ladder_capability/tool_workspace.rs"]
mod tool_workspace;

#[path = "issue_1066_ladder_capability/nested_delivery.rs"]
mod nested_delivery;
#[path = "agentic-coding/issue_1069_structural_edit.rs"]
mod structural_edits;

mod formal_ai;
mod issue_1175_routing;
#[path = "web-engine-core/issue_1177_code_task_handlers.rs"]
mod issue_1177_code_task_handlers;
mod software_project;
