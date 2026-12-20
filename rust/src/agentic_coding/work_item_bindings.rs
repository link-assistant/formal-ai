//! Literal source bindings for work-item evidence. Only a separate, explicit
//! replacement obligation can authorize a write. Build commands are never run.
use super::super::work_item_boundary_candidate::{
    BoundaryEffectOutcome, boundary_candidate_observations, plan_boundary_candidate_effect,
};
use super::super::work_item_file_io::WorkItemFileProgress;
use super::{
    AgenticPlan, ChatMessage, Evidence, Progress, ReadOutcome, Step, WorkItemReference, plan_read,
    read_attempt_for,
};
use regex::Regex;
use serde_json::{Value, json};
use std::sync::OnceLock;

macro_rules! pattern {
    ($expression:literal) => {{
        static PATTERN: OnceLock<Regex> = OnceLock::new();
        PATTERN.get_or_init(|| Regex::new($expression).expect("StaticBindingPattern"))
    }};
}

pub(super) fn workflow_audit(task: &str) -> bool {
    pattern!(r"(?i)\b(?:all|every|other|multiple|listed)\b[^.\n]{0,64}\bworkflows?\b")
        .is_match(task)
}

pub(super) fn workflow_path(path: &str) -> bool {
    pattern!(r"\A\.github/workflows/[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml\z").is_match(path)
}

pub(super) fn existing(text: &str) -> bool {
    pattern!(r"(?i)\bexisting\b").is_match(text)
}

// Group cargo audit fields before discarding unrelated log lines.
pub(super) fn cargo_warnings(text: &str) -> Vec<String> {
    let yanked = pattern!(r"(?i)\byanked\b");
    if !yanked.is_match(text) {
        return Vec::new();
    }
    let plain = pattern!(r"(?:\x1b|\^\[)\[[0-9;]*m").replace_all(text, "");
    pattern!(r"(?m)^.*?\bCrate:[ \t]+([\w-]+)[ \t]*\r?\n.*?\bVersion:[ \t]+([\w.-]+)[ \t]*\r?\n.*?\bWarning:[ \t]+yanked\b")
        .replace_all(&plain, "${1}@${2} yanked")
        .lines()
        .filter(|line| yanked.is_match(line))
        .take(16)
        .map(str::to_owned)
        .collect()
}

fn local(path: &str) -> bool {
    super::super::work_item_references::valid_relative(path)
        && !path
            .split('/')
            .any(|part| matches!(part, ".git" | "node_modules"))
}

fn docker(path: &str) -> bool {
    pattern!(r"(?:^|/)Dockerfile(?:\.[\w.-]+)?$").is_match(path)
}

fn build(path: &str) -> bool {
    pattern!(r"\.(?:ya?ml|sh|bash)$").is_match(path)
}

#[derive(Default)]
struct Bindings {
    edges: Vec<String>,
    truncated: bool,
    locks: Vec<Option<String>>,
}

impl Bindings {
    fn add(&mut self, value: &str) {
        let path = value.strip_prefix("./").unwrap_or(value);
        if self.edges.len() >= 64 {
            self.truncated = true;
            return;
        }
        if local(path)
            && (build(path)
                || pattern!(r"\.(?:mjs|cjs|js|py)$").is_match(path)
                || docker(path)
                || path.rsplit('/').next() == Some("Cargo.lock"))
            && !self.edges.iter().any(|known| known == path)
        {
            self.edges.push(path.to_owned());
        }
    }
}

fn build_bindings(path: &str, source: &str) -> Bindings {
    let mut bindings = Bindings::default();
    if !build(path) && !docker(path) {
        return bindings;
    }
    let mut checkouts = Vec::new();
    if pattern!(r"\.ya?ml$").is_match(path) {
        for step in pattern!(r"(?m)^ *- +").split(source) {
            if pattern!(r"\buses: *actions/checkout@").is_match(step)
                && pattern!(r"(?m)^ +repository:").is_match(step)
                && let Some(prefix) =
                    pattern!(r#"(?m)^ +path: *['"]?(?:\./)?([\w./-]+)"#).captures(step)
            {
                checkouts.push(format!("{}/", prefix[1].trim_end_matches('/')));
            }
        }
    }
    for raw in pattern!(r"\\\r?\n").replace_all(source, " ").lines() {
        let line = pattern!(r"(?:^|\s)#")
            .split(raw.trim())
            .next()
            .unwrap_or_default();
        if line.is_empty() {
            continue;
        }
        if docker(path)
            && pattern!(r"(?i)^COPY\s").is_match(line)
            && !pattern!(r"--from[= ]").is_match(line)
        {
            let mut fields = line.split_whitespace();
            fields.next_back();
            for token in fields.skip(1) {
                bindings.add(token);
            }
        }
        if let Some(file) =
            pattern!(r#"^(?:-\s*)?(?:(?:file|dockerfile):\s*['"]?([^\s'"]+)|uses:\s*['"]?(\./[^\s'"]+))['"]?$"#)
                .captures(line)
            && let Some(target) = file.get(1).or_else(|| file.get(2))
        {
            bindings.add(target.as_str());
        }
        let command = pattern!(r"^(?:-\s*)?(?:run:|RUN)\s*").replace(line, "");
        if pattern!(r"^docker\s+(?:buildx\s+)?build\b").is_match(&command) {
            if let Some(file) =
                pattern!(r#"\s(?:-f|--file)[= ]+['"]?([^\s'"]+)"#).captures(&command)
            {
                bindings.add(&file[1]);
            } else if pattern!(r"\s\./?$").is_match(&command) {
                bindings.add("Dockerfile");
            }
        }
        for call in pattern!(r#"(?:^|&&\s*|;\s*)(?:(?:bash|sh|node|python3?|source)\s+['"]?([.\w/-]+\.(?:sh|bash|mjs|cjs|js|py))|['"]?([.\w/-]+/[\w.-]+\.(?:sh|bash|mjs|cjs|js|py)))['"]?(?:\s|$)"#).captures_iter(&command) {
            if let Some(target) = call.get(1).or_else(|| call.get(2)) { bindings.add(target.as_str()); }
        }
        if pattern!(r"(?:^|&&\s*|;\s*)cargo\s+install\b").is_match(&command)
            && pattern!(r"\s--locked\b").is_match(&command)
        {
            let lock = pattern!(r#"\s--path[= ]+['"]?([^\s'"]+)"#)
                .captures(&command)
                .and_then(|entry| {
                    let raw = entry[1].trim_end_matches('/');
                    let directory = raw.strip_prefix("./").unwrap_or(raw);
                    if directory == "." {
                        Some("Cargo.lock".to_owned())
                    } else {
                        local(directory).then(|| format!("{directory}/Cargo.lock"))
                    }
                });
            if let Some(path) = &lock {
                bindings.add(path);
            }
            if bindings.locks.len() < 16 && !bindings.locks.contains(&lock) {
                bindings.locks.push(lock);
            }
        }
    }
    bindings.edges.retain(|target| {
        !checkouts
            .iter()
            .any(|prefix| target.starts_with(prefix.as_str()))
    });
    bindings
}

/// Breadth-first expansion. Explicit references have already had their turn.
pub(super) fn follow_inputs(
    task: &str,
    messages: &[ChatMessage],
    read: Option<&str>,
    progress: &Progress,
    roots: &[String],
    evidence: &mut Evidence,
    incomplete: &mut bool,
) -> Option<Step> {
    let mut seen: std::collections::BTreeSet<String> = evidence
        .observations
        .iter()
        .filter_map(|row| row["path"].as_str().map(str::to_owned))
        .collect();
    let mut scripts = 16;
    let mut inputs = 16;
    let mut pending = Vec::new();
    let mut index = 0;
    while index < evidence.sources.len() {
        let owner = evidence.paths[index].clone();
        let bindings = build_bindings(&owner, &evidence.sources[index]);
        index += 1;
        if bindings.truncated {
            evidence.unresolved.push(
                json!({"reference":owner,"kind":"build-input","reason":"BuildInputBudgetExceeded"}),
            );
        }
        for lock in bindings.locks {
            evidence.locks.push((owner.clone(), lock));
        }
        for path in bindings.edges {
            if !seen.insert(path.clone()) {
                continue;
            }
            let missing = |reason: &str| json!({"reference":owner, "target":path, "kind":"build-input", "reason":reason});
            let remaining =
                if !docker(&owner) && pattern!(r"\.(?:mjs|cjs|js|py|sh|bash)$").is_match(&path) {
                    &mut scripts
                } else {
                    &mut inputs
                };
            let Some(read) = read.filter(|_| *remaining > 0) else {
                evidence.unresolved.push(missing(if read.is_some() {
                    "BuildInputBudgetExceeded"
                } else {
                    "MissingReadTool"
                }));
                continue;
            };
            *remaining -= 1;
            let Some(attempt) = read_attempt_for(progress, &path, roots) else {
                match plan_read(messages, task, read, &path) {
                    Step::Plan(AgenticPlan::ToolCalls(calls)) => pending.extend(calls),
                    refused => return Some(refused),
                }
                if pending.len() == super::MAXIMUM_PAGE_FETCHES_PER_TURN {
                    return Some(Step::Plan(AgenticPlan::ToolCalls(pending)));
                }
                continue;
            };
            match evidence.observe(&owner, &path, attempt, "build-input") {
                ReadOutcome::Failed => evidence.unresolved.push(missing("CandidatesUnreadable")),
                ReadOutcome::Incomplete => *incomplete = true,
                ReadOutcome::Complete => {}
            }
        }
    }
    (!pending.is_empty()).then_some(Step::Plan(AgenticPlan::ToolCalls(pending)))
}

fn lock_checks(task: &str, evidence: &Evidence) -> Vec<Value> {
    let mut checks = Vec::new();
    for line in cargo_warnings(task).iter().chain(&evidence.warnings) {
        let Some(warning) =
            pattern!(r"\b([\w-]+)(?:@|[: ]+v?)(\d+\.\d+\.\d+(?:-[\w.-]+)?)\b").captures(line)
        else {
            continue;
        };
        let (name, version) = (&warning[1], &warning[2]);
        for (installer, path) in &evidence.locks {
            let source = path
                .as_ref()
                .and_then(|path| evidence.paths.iter().position(|file| file == path))
                .map_or("", |index| evidence.sources[index].as_str());
            let mut status = "pending";
            for block in pattern!(r"(?m)^\s*\[\[package\]\]\s*$")
                .split(source)
                .skip(1)
            {
                status = "failed";
                if pattern!(r#"(?m)^name\s*=\s*"([^"]+)""#)
                    .captures(block)
                    .is_some_and(|entry| &entry[1] == name)
                    && pattern!(r#"(?m)^version\s*=\s*"([^"]+)""#)
                        .captures(block)
                        .is_some_and(|entry| &entry[1] == version)
                {
                    status = "passed";
                    break;
                }
            }
            checks.push(json!({"kind":"locked-package","installer":installer,"path":path,"name":name,"version":version,"status":status}));
            if checks.len() == 16 {
                return checks;
            }
        }
    }
    checks
}

fn test_path(path: &str) -> bool {
    pattern!(r"(?:^|/)(?:tests?|specs?)/|\.(?:test|spec)\.").is_match(path)
}

fn interface_plans(
    requirements: &[Value],
    evidence: &Evidence,
    references: &[WorkItemReference],
) -> Vec<Value> {
    let mut plans: Vec<Value> = Vec::new();
    for row in requirements.iter().filter(|row| row["status"] == "unbound") {
        let Some(request) = pattern!(r"(?i)^(?:please\s+)?(?:create|add|introduce|implement|define|extract)\s+(?:(?:a|an|new|shared|common|[a-z]+\s+builder|function|helper|builder|interface|called|named)\s+)*(?:`([a-z][a-zA-Z0-9_]+)`|\b([a-z][a-zA-Z0-9_]+)\s*\()").captures(row["text"].as_str().unwrap_or_default()) else { continue; };
        let Some(name) = request
            .get(1)
            .or_else(|| request.get(2))
            .map(|m| m.as_str())
        else {
            continue;
        };
        let definition =
            pattern!(r"\b(?:function|fn|def|const|let|var|class)\s+([a-zA-Z_][a-zA-Z0-9_]*)\b");
        if plans.iter().any(|plan| plan["name"] == name)
            || evidence.sources.iter().any(|source| {
                definition
                    .captures_iter(source)
                    .any(|found| &found[1] == name)
            })
        {
            continue;
        }
        let mut callers = evidence
            .paths
            .iter()
            .filter(|path| {
                references.iter().any(|entry| {
                    !entry.external
                        && (&entry.target == *path || path.ends_with(&format!("/{}", entry.target)))
                })
            })
            .filter(|path| !test_path(path) && pattern!(r"\.(?:[cm]?[jt]s|py|rs)$").is_match(path))
            .collect::<Vec<_>>();
        let text = row["text"].as_str().unwrap_or_default();
        let named = callers
            .iter()
            .copied()
            .filter(|path| text.contains(path.rsplit('/').next().unwrap_or(path)))
            .collect::<Vec<_>>();
        if !named.is_empty() {
            callers = named;
        }
        let Some(first) = callers.first() else {
            continue;
        };
        let mut tests = references
            .iter()
            .filter(|entry| !entry.external && test_path(&entry.target))
            .map(|entry| entry.target.clone())
            .collect::<Vec<_>>();
        if tests.is_empty() {
            tests.push(
                pattern!(r"(\.[^.]+)$")
                    .replace(first, ".test$1")
                    .into_owned(),
            );
        }
        plans.push(json!({"kind":"create-interface","name":name,"span":row["span"],"callers":callers,"tests":tests,"status":"planned"}));
        if plans.len() == 8 {
            break;
        }
    }
    plans
}

fn independent_edit(
    requirements: &[Value],
    evidence: &Evidence,
    messages: &[ChatMessage],
    checks: &[Value],
) -> Option<Value> {
    let mut candidate = None;
    for row in requirements.iter().filter(|row| row["status"] == "unbound") {
        let Some(clause) = pattern!(r"^(?:Please )?[Ii]n `?([\w/-]+(?:\.[\w-]+)+)`?,? replace `([^`\n]+)` with `([^`\n]+)`\.?$").captures(row["text"].as_str()?) else { continue; };
        let (path, old, new) = (&clause[1], &clause[2], &clause[3]);
        if checks.iter().any(|check| {
            check["status"] != "passed"
                && (check["path"] == path || check["installer"] == path || docker(path))
        }) {
            continue;
        }
        if !local(path) || !evidence.paths.iter().any(|file| file == path) || old == new {
            continue;
        }
        let progress = WorkItemFileProgress::scan(messages);
        let contract = json!({"owner":path,"target":path});
        let receipt = boundary_candidate_observations(&contract, &progress);
        let Some(before) = receipt
            .get(path)
            .copied()
            .flatten()
            .filter(|source| source.complete && source.error.is_none())
            .and_then(|source| source.source.as_deref())
        else {
            continue;
        };
        if before.find(old).is_none() || before.find(old) != before.rfind(old) {
            continue;
        }
        if candidate.is_some() {
            return None;
        }
        let after = before.replacen(old, new, 1);
        let digest = |text: &str| crate::source_fetch::sha256_hex(text.as_bytes());
        candidate = Some(
            json!({"kind":"replace","path":path,"span":row["span"],"before":before,"after":after,
            "beforeIdentity":digest(before),"afterIdentity":digest(&after),"noOp":false}),
        );
    }
    candidate
}

#[derive(Default)]
pub(super) struct Plans {
    pub(super) candidates: Vec<Value>,
    pub(super) effects: Vec<Value>,
    pub(super) checks: Vec<Value>,
    pub(super) gap: Option<(&'static str, Vec<String>)>,
}

pub(super) fn plan_bindings(
    task: &str,
    messages: &[ChatMessage],
    tools: &[&str],
    requirements: &[Value],
    evidence: &Evidence,
    references: &[WorkItemReference],
    allow_edit: bool,
) -> Result<Plans, AgenticPlan> {
    let mut plans = Plans {
        candidates: interface_plans(requirements, evidence, references),
        checks: lock_checks(task, evidence),
        ..Plans::default()
    };
    let mut work = Vec::new();
    for candidate in &plans.candidates {
        let name = candidate["name"].as_str().unwrap_or_default();
        work.push(format!("create-interface:{name}"));
        for (key, operation) in [("callers", "bind-caller"), ("tests", "test-interface")] {
            for path in candidate[key]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                work.push(format!("{operation}:{path}"));
            }
        }
    }
    let mut gap = "InterfaceCreationPlanned";
    if allow_edit
        && let Some(mut edit) = independent_edit(requirements, evidence, messages, &plans.checks)
    {
        match plan_boundary_candidate_effect(&edit, messages, tools, task) {
            BoundaryEffectOutcome::Pending(step) => return Err(step),
            BoundaryEffectOutcome::Effect(effect) => {
                plans.effects.push(effect);
                gap = "IndependentCheckRequired";
            }
            BoundaryEffectOutcome::Gap(reason) | BoundaryEffectOutcome::Failure { reason, .. } => {
                gap = "IndependentEditUnverified";
                edit["reason"] = json!(reason);
            }
        }
        work.push(format!(
            "verify-edit:{}",
            edit["path"].as_str().unwrap_or_default()
        ));
        if let Some(view) = edit.as_object_mut() {
            view.remove("before");
            view.remove("after");
            view.remove("noOp");
        }
        plans.candidates.push(edit);
    }
    if !plans.candidates.is_empty() {
        plans.gap = Some((gap, work));
    }
    Ok(plans)
}
