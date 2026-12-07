//! Execute source-bound documentation and independent obligations after caller attachment intake.
use super::{
    AgenticPlan, ChatMessage, FinalDisposition, FinalResult, GeneralChangePlan, GeneralPlanMode,
    Progress, compose_general_change_plan, general_change_step, owned_creation_observation,
    plan_work_item_documentation, plan_work_item_execution, repository_work_item_objective,
    work_item_leads,
};
use crate::agentic_coding::general_planner::owned_declared_create_frame;
use crate::agentic_coding::observed_documentation::plan_observed_documentation;
use crate::agentic_coding::work_item_attachments::{
    attachment_transcription, collect_work_item_attachments,
};
use crate::agentic_coding::work_item_evidence::{
    add_missing_attachment_outcome, evidence_requirements, plan_work_item_evidence,
};
use crate::agentic_coding::work_item_report::{reported_work_item_record, work_item_record_final};
use serde_json::json;

/// A retrieved issue can require attachment evidence on a read-only client.
pub(in crate::agentic_coding) fn plan_attachment_work_item_continuation(
    messages: &[ChatMessage],
    tool_names: &[&str],
    plan: &GeneralChangePlan,
    result: &mut Option<FinalResult>,
) -> Option<AgenticPlan> {
    if plan.mode != GeneralPlanMode::RepositoryWorkItem {
        return None;
    }
    let progress = Progress::scan(messages);
    let objective = repository_work_item_objective(plan, &progress)?;
    let urls = work_item_leads(&objective, &plan.target).attachments;
    if urls.is_empty() {
        return None;
    }
    plan_attached_work_item(
        &objective,
        messages,
        tool_names,
        &plan.target,
        &progress,
        &urls,
        result,
    )
}

pub(super) fn plan_attached_work_item(
    task: &str,
    messages: &[ChatMessage],
    tools: &[&str],
    work_item: &str,
    progress: &Progress,
    urls: &[String],
    result: &mut Option<FinalResult>,
) -> Option<AgenticPlan> {
    let attachment = collect_work_item_attachments(task, work_item, urls, progress, tools);
    if let Some(step) = attachment.step {
        return Some(step);
    }
    let mut requirements = evidence_requirements(task, urls, &attachment.unresolved);
    let mut transcription = requirements
        .iter()
        .enumerate()
        .filter(|(_, row)| {
            row["attachmentDependencies"].is_array() && row["status"] != "blocked_missing_evidence"
        })
        .find_map(|(index, row)| {
            attachment_transcription(row, &attachment.observations)
                .map(|contract| (index, contract))
        });
    let independent: Vec<_> = requirements
        .iter()
        .enumerate()
        .filter(|(_, row)| row["status"] != "citation" && row["attachmentDependencies"].is_null())
        .filter_map(|(index, row)| row["text"].as_str().map(|text| (index, text)))
        .collect();
    let independent_task = independent
        .iter()
        .map(|(_, text)| *text)
        .collect::<Vec<_>>()
        .join("\n\n");
    let creation = independent
        .iter()
        .find(|(_, text)| owned_declared_create_frame(text).is_some())
        .and_then(|(index, text)| compose_general_change_plan(text).map(|plan| (*index, plan)));
    let plan_independent = |observed_result: &mut Option<FinalResult>| {
        if independent_task.is_empty() {
            return None;
        }
        plan_work_item_documentation(
            &independent_task,
            messages,
            tools,
            work_item,
            observed_result,
        )
        .or_else(|| {
            creation
                .as_ref()
                .map(|(_, plan)| general_change_step(messages, tools, plan, true, observed_result))
        })
        .or_else(|| {
            plan_work_item_execution(
                &independent_task,
                messages,
                tools,
                work_item,
                false,
                observed_result,
            )
        })
    };
    let blocked = requirements
        .iter()
        .any(|row| row["status"] == "blocked_missing_evidence");
    let mut observed_result = None;
    let mut step = if blocked {
        plan_independent(&mut observed_result)
    } else {
        None
    };
    if step.is_some() {
        transcription = None;
    } else if let Some((_, contract)) = &transcription {
        step = Some(plan_observed_documentation(
            task,
            messages,
            tools,
            &json!({"sources":[],"target":contract.target,"authority":"owned",
                "attachmentSource":true,"workItem":work_item}),
            |_sources, guide| {
                let content = if guide.contains(&contract.block) {
                    guide.to_owned()
                } else {
                    format!("{guide}\n\n{}", contract.block)
                };
                json!({"content":content,"binding":{"kind":"attachment-transcription","sources":contract.sources}})
            },
            &mut observed_result,
        ));
    } else if !blocked {
        step = plan_independent(&mut observed_result);
    }
    let Some(step) = step else {
        return plan_work_item_evidence(task, messages, tools, work_item, None, result);
    };
    let AgenticPlan::Final(answer) = &step else {
        return Some(step);
    };
    let mut payload = reported_work_item_record(answer).unwrap_or_else(|| json!({}));
    // An accepted independent action does not end the remaining evidence reads.
    let evidence = if blocked {
        match plan_work_item_evidence(task, messages, tools, work_item, None, &mut None) {
            Some(step @ AgenticPlan::ToolCalls(_)) => return Some(step),
            Some(AgenticPlan::Final(answer)) => reported_work_item_record(&answer),
            None => None,
        }
    } else {
        None
    };
    let observed_reason = payload["reason"].as_str().map(str::to_owned);
    let transcription_verified = observed_reason
        .as_deref()
        .is_some_and(|reason| matches!(reason, "UsefulCandidateReadbackVerified" | "VerifiedNoOp"));
    let origin = observed_result.as_ref().map(|value| value.origin.as_str());
    let owned_creation = if transcription.is_none() && origin == Some("general_change_verified") {
        creation.as_ref().and_then(|(index, plan)| {
            owned_creation_observation(plan, progress).map(|observation| (*index, observation))
        })
    } else {
        None
    };
    let accepted: Vec<_> = independent
        .iter()
        .filter(|(index, text)| {
            owned_creation
                .as_ref()
                .is_some_and(|(created, _)| index == created)
                || payload["requirements"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|row| row["status"] == "verified" && row["text"] == *text)
        })
        .map(|(index, _)| *index)
        .collect();
    for index in accepted {
        requirements[index]["status"] = json!("verified");
    }
    if let Some((index, _)) = transcription.filter(|_| transcription_verified) {
        requirements[index]["status"] = json!("verified");
    }
    let verified = requirements.iter().any(|row| row["status"] == "verified");
    let complete = verified
        && requirements
            .iter()
            .all(|row| row["status"] == "verified" || row["status"] == "citation");
    let mut observations = attachment.observations;
    observations.extend(
        payload["observations"]
            .as_array()
            .into_iter()
            .flatten()
            .cloned(),
    );
    let mut unresolved = attachment.unresolved;
    unresolved.extend(
        payload["unresolved"]
            .as_array()
            .into_iter()
            .flatten()
            .cloned(),
    );
    if let Some((_, creation)) = owned_creation {
        observations.push(json!({"path":creation.target,"complete":true,
            "sourceIdentity":crate::source_fetch::sha256_hex(creation.source.as_bytes())}));
        payload["effects"] = json!([{"path":creation.target,"kind":"create"}]);
        payload["authored"] = json!(true);
    }
    if let Some(evidence) = evidence {
        for row in evidence["observations"].as_array().into_iter().flatten() {
            if row["kind"] != "attachment"
                && !(row["path"].is_string()
                    && observations
                        .iter()
                        .any(|known| known["path"] == row["path"]))
            {
                observations.push(row.clone());
            }
        }
        unresolved.extend(
            evidence["unresolved"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|row| row["kind"] != "attachment")
                .cloned(),
        );
    }
    if complete {
        payload["remainingWork"] = json!([]);
    }
    payload["schema"] = json!("repository-work-item-evidence/v1");
    payload["workItem"] = json!(work_item);
    payload["taskIdentity"] = json!(crate::source_fetch::sha256_hex(task.as_bytes()));
    payload["requirements"] = json!(requirements);
    payload["observations"] = json!(observations);
    payload["unresolved"] = json!(unresolved);
    payload["verified"] = json!(verified);
    payload["complete"] = json!(complete);
    add_missing_attachment_outcome(&mut payload);
    let blocked = payload["terminalState"] == "blocked_missing_evidence";
    payload["reason"] = json!(if blocked {
        "blocked_missing_evidence"
    } else {
        observed_reason
            .as_deref()
            .or(origin)
            .unwrap_or("IndependentWorkUnverified")
    });
    if let Some(reason) = observed_reason {
        payload["observedChangeReason"] = json!(reason);
    }
    let disposition = if blocked {
        FinalDisposition::Gap
    } else if complete {
        FinalDisposition::Finding
    } else {
        observed_result.map_or(FinalDisposition::Gap, |value| value.disposition)
    };
    Some(work_item_record_final(
        payload,
        task,
        disposition,
        "repository_work_item_attachment_evidence",
        result,
    ))
}
