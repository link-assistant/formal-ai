//! Issue #1668: "Как пользоваться OBS для записи видео с экрана компьютера?"
//! went to `list_dir` under Claude Code's tool set, because "компьютер" was
//! read as a container on this machine. A question about *how to do*
//! something names a kind of thing, or where the procedure runs, so it must
//! reach the web/wikiHow procedure lane. A request to *write* into a file must
//! reach `write_file` in every language, not `read_file`. The JS twin is
//! `rust/tests/web/issue-1668/how-to-routing.test.mjs`.

use formal_ai::capability_routing::{Locus, RoutingOutcome, route, route_decision};
use formal_ai::solver::solve;

const CLAUDE_CODE_TOOLS: &[&str] = &["Bash", "Read", "Grep"];

const ROUTED_CAPABILITIES: &[&str] = &[
    "web_fetch",
    "web_search",
    "read_file",
    "write_file",
    "list_dir",
    "grep",
    "shell",
];

#[test]
fn how_to_questions_about_a_computer_are_procedures_not_listings() {
    for prompt in [
        "Как пользоваться OBS для записи видео с экрана компьютера?",
        "How do I use OBS to record my computer screen?",
        "¿Cómo usar OBS para grabar la pantalla del ordenador?",
        "如何使用OBS录制电脑屏幕？",
        "कंप्यूटर स्क्रीन रिकॉर्ड करने के लिए OBS का उपयोग कैसे करें?",
        "How do I install OBS on my computer?",
        "Как установить OBS на моём компьютере?",
        "¿Cómo instalo OBS en mi ordenador?",
        "在我的电脑上如何安装OBS？",
        "कंप्यूटर पर OBS कैसे इंस्टॉल करें?",
    ] {
        let decision = route_decision(prompt, CLAUDE_CODE_TOOLS);
        assert_ne!(decision.locus, Locus::Workspace, "{prompt:?}: {decision:?}");
        assert!(
            !matches!(&decision.outcome, RoutingOutcome::Lowered { preferred, .. } if preferred == "list_dir"),
            "{prompt:?}: {decision:?}"
        );
    }
}

#[test]
fn real_container_requests_keep_their_workspace_scope() {
    for prompt in [
        "Show the files in this folder",
        "Покажи файлы на рабочем столе",
        "What files are on my computer?",
        "मेरे कंप्यूटर पर कौन सी फ़ाइलें हैं?",
        "在我的电脑上有哪些文件？",
        "How do I list files on my desktop?",
    ] {
        let decision = route_decision(prompt, CLAUDE_CODE_TOOLS);
        assert_eq!(decision.locus, Locus::Workspace, "{prompt:?}: {decision:?}");
    }
}

#[test]
fn writing_into_a_file_routes_to_write_file_in_every_language() {
    for prompt in [
        "Write a greeting to notes.txt",
        "Напиши приветствие в notes.txt",
        "notes.txt में एक अभिवादन लिखो",
        "把问候写入 notes.txt",
        "Escribe un saludo en notes.txt",
    ] {
        assert_eq!(
            route(prompt, ROUTED_CAPABILITIES),
            RoutingOutcome::Routed {
                capability: String::from("write_file")
            },
            "{prompt:?}"
        );
    }
    for prompt in [
        "Write the contents of notes.txt",
        "Напиши содержимое notes.txt",
        "Escribe el contenido de notes.txt",
    ] {
        assert_eq!(
            route(prompt, ROUTED_CAPABILITIES),
            RoutingOutcome::Routed {
                capability: String::from("read_file")
            },
            "{prompt:?}"
        );
    }
}

#[test]
fn the_capability_gap_speaks_the_prompt_language() {
    let answer = solve("Напиши приветствие в notes.txt");
    assert!(
        answer
            .answer
            .starts_with("Этот запрос относится к возможности `write_file`"),
        "{}",
        answer.answer
    );
}
