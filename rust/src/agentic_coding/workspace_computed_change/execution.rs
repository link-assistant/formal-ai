//! Execution of source-derived computed workspace edits.
use super::ComputedChange;
use crate::agentic_coding::code_artifact::{
    source_from_agent_read_result, source_from_read_result,
};
use crate::agentic_coding::code_task::render_seeded_outcome;
use crate::agentic_coding::final_result::FinalResult;
use crate::agentic_coding::intent_router::edit_arguments;
use crate::agentic_coding::planner::{
    AgenticPlan, Capability, plan_one, tool_for, write_arguments,
};
use crate::agentic_coding::progress::{Progress, source_read_path};
use crate::agentic_coding::tool_result::{SourceReadObservation, observed_digest_matches};
use crate::agentic_coding::workspace_change::{
    VerifiedChange, plan_digest_verification, plan_edit_failure, plan_edit_preimage_gap,
    plan_edit_read_verification, read_arguments, result_for_edit, result_for_path,
};
use crate::agentic_coding::workspace_line_operation::drops_most_of_file;
use crate::agentic_coding::write_request::safe_relative_path;
use crate::protocol::ChatMessage;
use crate::source_fetch::sha256_hex;

/// The numbered Agent CLI display can omit one final newline. Recover the
/// exact preimage using an independent observation before the mutation.
fn numbered_preimage(
    progress: &Progress,
    target: &str,
    observation: Option<&SourceReadObservation>,
    tool_names: &[&str],
    result: &mut Option<FinalResult>,
) -> Option<Result<String, AgenticPlan>> {
    let run = tool_for(tool_names, Capability::Run)?;
    let observed = observation?;
    let source = observed.source.as_deref()?;
    let attempts = progress.research_attempts();
    let index = attempts.iter().position(|attempt| {
        attempt
            .source_observation()
            .is_some_and(|item| std::ptr::eq(item, observed))
    })?;
    let read = &attempts[index];
    if !safe_relative_path(target)
        || source_read_path(read.arguments.as_deref()?)?
            != progress.projected_source_path(target)?
        || source_from_agent_read_result(&read.detail)? != source
    {
        return None;
    }
    let command = Progress::preimage_command(target);
    let probe = attempts.get(index + 1);
    if probe.is_none() && progress.described_command_attempt(&command).is_none() {
        return Some(Err(plan_one(
            run,
            serde_json::json!({"command":command}).to_string(),
        )));
    }
    if let Some(probe) = probe
        && progress.preimage_probe(probe, target)
        && let Some(raw) = probe.raw_receipt.as_deref()
    {
        if observed_digest_matches(raw, &sha256_hex(source.as_bytes())) {
            return Some(Ok(source.to_owned()));
        }
        let terminated = format!("{source}\n");
        if observed_digest_matches(raw, &sha256_hex(terminated.as_bytes())) {
            return Some(Ok(terminated));
        }
    }
    Some(Err(plan_edit_preimage_gap(target, result)))
}

pub(in crate::agentic_coding) fn plan_computed_change_step(
    task: &str,
    current_turn: &[ChatMessage],
    tool_names: &[&str],
    change: &ComputedChange,
    result: &mut Option<FinalResult>,
) -> Option<AgenticPlan> {
    let target = change.target.as_str();
    let Some(read) = result_for_path(current_turn, Capability::Read, target, None) else {
        let tool = tool_for(tool_names, Capability::Read)?;
        return Some(plan_one(tool, read_arguments(target)));
    };
    // A read that came back as the client's file block is the file, whatever
    // its text says: a ledger that quotes error lines is not a missing file.
    let read_missing = source_from_agent_read_result(&read).is_none()
        && crate::agentic_coding::tool_result::failure_message(&read, false, true).is_some();
    let progress = Progress::scan(current_turn);
    let preimage = progress.source_read_before_latest_mutation_for(target, Capability::Edit);
    if preimage.is_none() && progress.attempted_mutation_for(target, Capability::Edit) {
        return Some(plan_edit_preimage_gap(target, result));
    }
    let fresh = if preimage.is_none() {
        progress.fresh_source_read_for(target)
    } else {
        None
    };
    let observation = preimage
        .or(fresh)
        .or_else(|| progress.source_read_before_latest_mutation_for(target, Capability::Write));
    if observation.is_none() && progress.has_run(&Progress::preimage_command(target)) {
        return Some(plan_edit_preimage_gap(target, result));
    }
    let complete_source =
        match numbered_preimage(&progress, target, observation, tool_names, result) {
            Some(Err(plan)) => return Some(plan),
            Some(Ok(source)) => Some(source),
            None => preimage
                .or(fresh)
                .and_then(|observed| observed.source.clone()),
        };
    let missing = complete_source.is_none() && read_missing;
    let source = complete_source.unwrap_or_else(|| {
        if missing {
            String::new()
        } else {
            source_from_read_result(&read)
        }
    });

    if let Some(answer) = crate::agentic_coding::edit_scope::scoped_decline(task, target, &source) {
        return Some(AgenticPlan::Final(answer));
    }
    let Some(updated) = change
        .compute(&source, missing)
        .filter(|updated| *updated != source)
    else {
        // Text the change names that the file no longer holds is the answer (G87).
        let absent = if missing {
            None
        } else {
            change.absent_text_answer(task, &source)
        };
        return Some(AgenticPlan::Final(match absent {
            Some(answer) => answer,
            None => render_seeded_outcome("coding_workspace_verification_failed", task, target)?,
        }));
    };
    // A change that would drop most of the file is refused unless its request
    // states that extent (PR #1188 T29).
    if !change.bounded() && drops_most_of_file(&source, &updated) {
        return Some(AgenticPlan::Final(render_seeded_outcome(
            "coding_workspace_fragment_refused",
            task,
            target,
        )?));
    }
    let (intent, reported) = change.reported(&source);
    let slots: Vec<(&str, &str)> = reported
        .iter()
        .map(|(slot, value)| (*slot, value.as_str()))
        .collect();
    let values = change.reported_values(&source);
    let list_slots: Vec<(&str, &[String])> = values
        .as_deref()
        .map(|values| vec![(concat!("{", "old", "}"), values)])
        .unwrap_or_default();
    let verified = VerifiedChange {
        target,
        expected: &updated,
        intent,
        slots: &slots,
        list_slots: &list_slots,
    };
    if let Some((old, new)) = change.edit(&source, &updated)
        && let Some(tool) = tool_for(tool_names, Capability::Edit)
    {
        if result_for_edit(current_turn, target, &old, &new).is_none() {
            if !progress.attempted_mutation_for(target, Capability::Edit) && fresh.is_none() {
                let read_tool = tool_for(tool_names, Capability::Read)?;
                return Some(plan_one(read_tool, read_arguments(target)));
            }
            return Some(plan_one(tool, edit_arguments(target, &old, &new)));
        }
        if let Some(failed) = plan_edit_failure(
            task,
            current_turn,
            tool,
            &edit_arguments(target, &old, &new),
            result,
        ) {
            return Some(failed);
        }
        if let Some(observed) = plan_edit_read_verification(
            task,
            current_turn,
            tool_names,
            &verified,
            &edit_arguments(target, &old, &new),
            result,
        ) {
            return Some(observed);
        }
        return plan_digest_verification(task, current_turn, tool_names, &verified, result);
    }
    if result_for_path(current_turn, Capability::Write, target, Some(&updated)).is_none() {
        let tool = tool_for(tool_names, Capability::Write)?;
        return Some(plan_one(tool, write_arguments(target, &updated)));
    }
    plan_digest_verification(task, current_turn, tool_names, &verified, result)
}
