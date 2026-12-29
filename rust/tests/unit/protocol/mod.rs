//! Tests grouped by protocol module evidence.

#[path = "agent_command_streams.rs"]
mod agent_command_streams;
#[path = "issue_1110_portable_rewrite.rs"]
mod issue_1110_portable_rewrite;
#[path = "issue_1138_agent_cli_ladder_recall.rs"]
mod issue_1138_agent_cli_ladder_recall;
#[path = "issue_1668_question_rounds.rs"]
mod issue_1668_question_rounds;
#[path = "issue_671_planner_tool_alias.rs"]
mod issue_671_planner_tool_alias;
#[path = "issue_819_narration.rs"]
mod issue_819_narration;
#[path = "tool_result_presentation.rs"]
mod tool_result_presentation;

mod issue_1587_request_context;
mod physical_lines;
