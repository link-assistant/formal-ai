//! Replay the existing shell documentation and download retry contracts without
//! compiling the monolithic unit target.

// The source cache tests include the production transport, which calls crate::source_fetch.
use ::formal_ai::source_fetch;

#[path = "docs_requirements/agent_cli_shell.rs"]
mod agent_cli_shell;
#[path = "ci-cd/network_download_retry.rs"]
mod network_download_retry;
mod source_cache_budget;
// Issue #1639: the minimal-core census pin ran only in the main-only full
// shards, so a new handler source reached `main` before the pin moved.
#[path = "minimal_core_and_seed_metadata.rs"]
mod minimal_core_and_seed_metadata;

// Main run 46162543643 first exercised these offline routing and seed cases.
#[path = "seed/issue_1085_rule_interpreter.rs"]
mod issue_1085_rule_interpreter;
mod issue_1085_upstream_frontier;
#[path = "agentic-coding/issue_1558_reference_resolution.rs"]
mod issue_1558_reference_resolution;
#[path = "agentic-coding/issue_1562_cited_programs.rs"]
mod issue_1562_cited_programs;
#[path = "issue_1582_permissions.rs"]
mod issue_1582_permissions;
#[path = "agentic-coding/issue_716_agentic_execution.rs"]
mod issue_716_agentic_execution;
#[path = "agentic-coding/issue_716_execution_learning.rs"]
mod issue_716_execution_learning;
mod issue_819_followup;
#[path = "issue_918_handler_rules_batch.rs"]
mod issue_918_handler_rules_batch;
#[path = "agentic-coding/work_item_report_outcome.rs"]
mod work_item_report_outcome;

// The stateful Telegram bot uses a fake Bot API and Docker by default in these tests.
mod issue_1677_telegram_bot;

#[path = "capability-routing/issue_1175_claim_routing.rs"]
mod issue_1175_claim_routing;
#[path = "capability-routing/issue_1668_procedure_scope.rs"]
mod issue_1668_procedure_scope;
mod issue_701_dreaming_amendment_class;
#[path = "memory/issue_714_agentic_mode.rs"]
mod issue_714_agentic_mode;
