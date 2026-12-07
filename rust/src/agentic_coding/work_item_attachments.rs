//! Caller-side attachment observations. JavaScript twin: work_item_attachments.mjs.
use super::capability_router::shell_command_tool;
use super::planner::{AgenticPlan, plan_one};
use super::progress::Progress;
use super::qualified_tool_observation::Binding;
use super::tool_result::{incomplete_receipt, observed_payload};
use crate::portable_string_contracts::quote_shell_word;
use crate::source_fetch::sha256_hex;
use regex::Regex;
use serde_json::{Value, json};
use std::sync::OnceLock;

const PROGRAM: &str =
    include_str!("../../embedded/data/agentic-coding/work-item-attachment-materializer.py");
const SCHEMA: &str = "formal-ai-work-item-attachment/v1";
const PREFIX: &str = "FORMAL_AI_ATTACHMENT_V1 ";
const MAXIMUM_BYTES: u64 = 2 * 1024 * 1024;
const MAXIMUM_TEXT: usize = 4096;
const MAXIMUM_ATTACHMENTS: usize = 4;
const REASONS: &[&str] = &[
    "AttachmentRedirectRefused",
    "AttachmentOriginUnsupported",
    "AttachmentMediaUnsupported",
    "AttachmentByteLimit",
    "AttachmentDownloadFailed",
    "AttachmentIncompleteDownload",
    "AttachmentSvgDeclarationRefused",
    "AttachmentMediaMismatch",
    "AttachmentPixelLimit",
    "AttachmentOcrUnavailable",
    "AttachmentNoObservedText",
    "AttachmentTextLimit",
    "AttachmentTextInvalid",
    "AttachmentDeadlineExceeded",
];

struct Receipt {
    metadata: Option<Value>,
    extraction: Option<Value>,
    reason: Option<String>,
}

fn parse_receipt(raw: &str, url: &str, request_identity: &str) -> Option<Receipt> {
    if raw.len() > 32768 || incomplete_receipt(raw) {
        return None;
    }
    let output = observed_payload(raw)?;
    let receipt: Value = serde_json::from_str(output.trim().strip_prefix(PREFIX)?).ok()?;
    if receipt["schema"] != SCHEMA
        || receipt["url"] != url
        || receipt["requestIdentity"] != request_identity
    {
        return None;
    }
    let media = receipt["mediaType"].as_str();
    let metadata = receipt["byteLength"].as_u64().zip(receipt["sourceIdentity"].as_str())
        .filter(|(bytes, identity)| (1..=MAXIMUM_BYTES).contains(bytes) && identity.len() == 64
            && identity.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
            && matches!(media, Some("image/png" | "image/svg+xml")))
        .map(|(bytes, identity)| json!({"mediaType":media,"byteLength":bytes,"sourceIdentity":identity}));
    if receipt["status"] == "unavailable" && receipt.get("extraction").is_none() {
        let reason = receipt["reason"]
            .as_str()
            .filter(|reason| REASONS.contains(reason))?;
        if metadata.is_none()
            && ["mediaType", "byteLength", "sourceIdentity"]
                .iter()
                .any(|key| receipt.get(key).is_some())
        {
            return None;
        }
        return Some(Receipt {
            metadata,
            extraction: None,
            reason: Some(reason.to_owned()),
        });
    }
    let metadata = metadata?;
    let extraction = &receipt["extraction"];
    let text = extraction["text"].as_str()?;
    let ocr = media == Some("image/png");
    let method = if ocr { "ocr" } else { "svg-text" };
    if receipt["status"] != "observed"
        || text.trim().is_empty()
        || text.len() > MAXIMUM_TEXT
        || text.bytes().any(|b| b < 32 && !matches!(b, b'\n' | b'\t'))
        || extraction["method"] != method
        || extraction["uncertain"].as_bool() != Some(ocr)
    {
        return None;
    }
    Some(Receipt {
        metadata: Some(metadata),
        extraction: Some(json!({"method":method,"uncertain":ocr,"text":text})),
        reason: None,
    })
}

#[derive(Default)]
pub(super) struct AttachmentEvidence {
    pub(super) observations: Vec<Value>,
    pub(super) unresolved: Vec<Value>,
    pub(super) step: Option<AgenticPlan>,
}

pub(super) fn collect_work_item_attachments(
    task: &str,
    work_item: &str,
    urls: &[String],
    progress: &Progress,
    tools: &[&str],
) -> AttachmentEvidence {
    static PUBLIC_URL: OnceLock<Regex> = OnceLock::new();
    let mut evidence = AttachmentEvidence::default();
    let shell = shell_command_tool(tools);
    for (index, url) in urls.iter().enumerate() {
        let mut reason = "AttachmentContentUnavailable".to_owned();
        if index >= MAXIMUM_ATTACHMENTS {
            reason = "AttachmentBudgetExceeded".to_owned();
        } else if !PUBLIC_URL.get_or_init(|| Regex::new(
            r"\Ahttps://(?:github\.com/user-attachments/assets/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|user-images\.githubusercontent\.com/[0-9]+/[A-Za-z0-9_.-]+)\z",
        ).expect("PublicGitHubAttachmentUrl")).is_match(url) {
            reason = "AttachmentOriginUnsupported".to_owned();
        } else if let Some(shell) = shell {
            let identity = sha256_hex(format!("{task}\0{work_item}\0{url}").as_bytes());
            let command = format!("python3 -c {} {} {}", quote_shell_word(PROGRAM),
                quote_shell_word(url), quote_shell_word(&identity));
            if progress.run_count_for(&command) == 0 {
                // Keep one caller image decoder active at a time.
                evidence.step = Some(plan_one(shell, json!({"command":command}).to_string()));
                return evidence;
            }
            let receipt = progress.described_command_attempt(&command)
                .filter(|attempt| attempt.binding == Binding::Exact && attempt.succeeded && attempt.has_receipt())
                .and_then(|attempt| parse_receipt(&attempt.detail, url, &identity));
            if let Some(receipt) = receipt {
                if let Some(mut observation) = receipt.metadata {
                    observation["kind"] = json!("attachment");
                    observation["url"] = json!(url);
                    observation["authority"] = json!("evidence-only");
                    observation["complete"] = json!(receipt.extraction.is_some());
                    if let Some(extraction) = receipt.extraction {
                        observation["extraction"] = extraction;
                        evidence.observations.push(observation);
                        continue;
                    }
                    evidence.observations.push(observation);
                }
                if let Some(failure) = receipt.reason {
                    reason = failure;
                }
            } else {
                reason = "AttachmentObservationUnverified".to_owned();
            }
        }
        evidence
            .unresolved
            .push(json!({"kind":"attachment","reference":url,"target":url,"reason":reason}));
    }
    evidence
}

pub(super) fn bind_requirements(requirements: &mut [Value], urls: &[String], unresolved: &[Value]) {
    static MENTION: OnceLock<Regex> = OnceLock::new();
    static MARKUP: OnceLock<Regex> = OnceLock::new();
    if urls.is_empty() {
        return;
    }
    for requirement in requirements {
        if requirement["status"] == "citation" {
            continue;
        }
        let text = requirement["text"].as_str().unwrap_or_default();
        if MARKUP
            .get_or_init(|| {
                Regex::new(r"(?i)\A(?:(?:<img\b[^>]*>|!\[[^\]\n]*\]\([^\n]*?\))\s*)+\z")
                    .expect("AttachmentMarkup")
            })
            .is_match(text.trim())
        {
            requirement["status"] = json!("citation");
            continue;
        }
        let mut dependencies: Vec<&String> = urls
            .iter()
            .filter(|url| text.contains(url.as_str()))
            .collect();
        if dependencies.is_empty() && MENTION.get_or_init(|| Regex::new(
            r"(?i)\b(?:(?:the|this|these|those|above|below)\s+(?:attached\b|attachments?\b|screenshots?\b)|attached\s+(?:images?|diagrams?|png|svg|screenshots?|files?)\b)|\b(?:document|describe|transcribe)\s+(?:(?:the|this|these)\s+(?:images?|diagrams?|png|svg)\b|(?:this|these|it|them)\b)",
        ).expect("AttachmentMention")).is_match(text) {
            dependencies.extend(urls);
        }
        if dependencies.is_empty() {
            continue;
        }
        let missing: Vec<_> = unresolved
            .iter()
            .filter_map(|row| row["reference"].as_str())
            .filter(|url| {
                dependencies
                    .iter()
                    .any(|dependency| dependency.as_str() == *url)
            })
            .collect();
        requirement["attachmentDependencies"] = json!(dependencies);
        if !missing.is_empty() {
            requirement["status"] = json!("blocked_missing_evidence");
            requirement["missingEvidence"] = json!(missing);
        }
    }
}

pub(super) struct Transcription {
    pub(super) target: String,
    pub(super) block: String,
    pub(super) sources: Vec<Value>,
}

/// A small, explicit documentation contract. Attachment text supplies only quoted data.
pub(super) fn attachment_transcription(
    requirement: &Value,
    observations: &[Value],
) -> Option<Transcription> {
    static CONTRACT: OnceLock<Regex> = OnceLock::new();
    let text = requirement["text"].as_str()?.trim();
    let target = CONTRACT.get_or_init(|| Regex::new(
        r"(?i)\A(?:append (?:an? )?transcription of|transcribe)\s+(?:(?:the\s+)?(?:attached\s+)?(?:attachments?|screenshots?|images?|diagrams?|png|svg)|(?:\[[^\]\n]+\]\()?https://[^\s()]+\)?)\s+(?:to|into|in)\s+`?([A-Za-z0-9_][A-Za-z0-9_./-]*\.md)`?\.?\z",
    ).expect("AttachmentTranscriptionContract")).captures(text)?.get(1)?.as_str();
    if target
        .split('/')
        .any(|part| matches!(part, "" | "." | ".."))
    {
        return None;
    }
    let mut sources = Vec::new();
    let mut blocks = Vec::new();
    for dependency in requirement["attachmentDependencies"].as_array()? {
        let row = observations
            .iter()
            .find(|row| row["url"] == *dependency && row["complete"] == true)?;
        let url = row["url"].as_str()?;
        let text = row["extraction"]["text"].as_str()?;
        let longest = text
            .split(|character| character != '`')
            .map(str::len)
            .max()
            .unwrap_or(0)
            .max(2);
        let fence = "`".repeat(longest + 1);
        let label_key = if row["extraction"]["uncertain"] == true {
            "attachment-ocr-label"
        } else {
            "attachment-svg-label"
        };
        let label = crate::seed::agentic_message(label_key, &[]);
        blocks.push(format!("{label} — {url}\n\n{fence}text\n{text}\n{fence}\n"));
        sources.push(row["sourceIdentity"].clone());
    }
    Some(Transcription {
        target: target.to_owned(),
        block: blocks.join("\n"),
        sources,
    })
}
