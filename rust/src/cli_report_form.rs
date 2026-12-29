//! Prefilled GitHub issue form for `formal-ai report create-issue` (#1668).
//!
//! In the issue's Codex session `gh` was not signed in. The command uploaded
//! the context gist first, failed there, and the user got a quoted, escaped
//! `gh auth login` hint instead of a report. A signed-out `gh` is detected up
//! front now. The body is rendered with an inline excerpt instead of a gist,
//! and the command prints GitHub's prefilled issue form. One click in a browser
//! files the report, which is what the web reporter does too.

use std::process::Command;
use std::time::Duration;

/// GitHub serves `issues/new` URLs up to this many characters (issue #140).
const GITHUB_URL_LIMIT: usize = 8192;
/// Headroom for browsers that count the URL slightly differently (issue #140).
const URL_SAFETY_MARGIN: usize = 16;
/// The Markdown code fence that must be closed if the body is cut inside one.
const CODE_FENCE: &str = "```";

/// Whether `gh` holds a token for github.com, from its config or `GH_TOKEN`.
///
/// `gh auth token` answers offline, unlike `gh auth status`, so a client
/// sandbox without network access is not mistaken for a signed-out `gh`.
pub(crate) fn gh_signed_in() -> bool {
    let mut command = Command::new("gh");
    command.args(["auth", "token", "--hostname", "github.com"]);
    formal_ai::bounded_process::command_output(command, Duration::from_secs(30), 4096, 4096)
        .is_ok_and(|output| output.status.success())
}

/// The `issues/new` URL that opens `repo`'s form filled with `title` and `body`.
///
/// When the whole body does not fit GitHub's URL limit, the longest run of
/// leading lines that does is kept, an open code fence is closed, and `note`
/// says where the rest is.
pub(crate) fn prefilled_issue_url(repo: &str, title: &str, body: &str, note: &str) -> String {
    let complete = form_url(repo, title, body);
    if url_fits(&complete) {
        return complete;
    }
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let (mut fits, mut overflows) = (0, lines.len());
    while overflows - fits > 1 {
        let middle = usize::midpoint(fits, overflows);
        if url_fits(&form_url(repo, title, &cut_body(&lines[..middle], note))) {
            fits = middle;
        } else {
            overflows = middle;
        }
    }
    form_url(repo, title, &cut_body(&lines[..fits], note))
}

fn url_fits(url: &str) -> bool {
    url.chars().count() <= GITHUB_URL_LIMIT - URL_SAFETY_MARGIN
}

fn cut_body(lines: &[&str], note: &str) -> String {
    let mut body = lines.concat();
    if !body.is_empty() && !body.ends_with('\n') {
        body.push('\n');
    }
    let fences = lines
        .iter()
        .filter(|line| line.trim_start().starts_with(CODE_FENCE))
        .count();
    if fences % 2 == 1 {
        body.push_str(CODE_FENCE);
        body.push('\n');
    }
    body.push('\n');
    body.push_str(note);
    body
}

fn form_url(repo: &str, title: &str, body: &str) -> String {
    let mut url = url::Url::parse("https://github.com/").expect("static GitHub URL parses");
    url.set_path(&format!("{repo}/issues/new"));
    url.query_pairs_mut()
        .append_pair("title", title)
        .append_pair("body", body);
    url.into()
}
