//! Issue #1668: "Как пользоваться OBS для записи видео с экрана компьютера?"
//! went to `list_dir` under Claude Code's tool set, because "компьютер" was
//! read as a container on this machine. A question about *how to do*
//! something names a kind of thing, or where the procedure runs, so it must
//! reach the web/wikiHow procedure lane. A request to *write* into a file must
//! reach `write_file` in every language, not `read_file`. The JS twin is
//! `rust/tests/web/issue-1668/how-to-routing.test.mjs`.

use formal_ai::capability_routing::{Act, Locus, RoutingOutcome, acts, route, route_decision};
use formal_ai::how_to_guide::task_in_prompt_casing;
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
        "Write notes.txt",
        "Write a greeting to notes.txt",
        "Write a greeting in the file notes.txt",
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
fn writing_a_regular_expression_keeps_its_specialized_route() {
    for (language, prompt) in [
        ("English", "Write a regular expression for a date"),
        ("Russian", "Напиши регулярное выражение для даты"),
        ("Hindi", "तारीख के लिए रेगुलर एक्सप्रेशन लिखो"),
        ("Chinese", "写一个日期的正则表达式"),
        ("Spanish", "Escribe una expresión regular para una fecha"),
    ] {
        assert!(
            !acts(prompt).contains(&Act::Compose),
            "{language}: {prompt}"
        );
    }
}

#[test]
fn writing_about_an_existing_path_does_not_route_to_write_file() {
    for prompt in [
        "Write a regex that matches foo.txt",
        "Write a regex for file foo.txt",
        "Write a regex that matches file foo.txt",
        "Write a regex for the entries in foo.txt",
        "Write a parser for the contents of foo.txt",
        "Write a Python function using input.csv",
        "Напиши выражение для foo.txt",
        "Напиши выражение для файла foo.txt",
        "foo.txt के लिए रेगुलर एक्सप्रेशन लिखो",
        "foo.txt में मौजूद तारीखों के लिए रेगुलर एक्सप्रेशन लिखो",
        "写一个匹配 foo.txt 的正则表达式",
        "写一个匹配文件 foo.txt 的正则表达式",
        "Escribe una expresión regular que coincida con foo.txt",
        "Escribe una expresión regular para el archivo foo.txt",
    ] {
        assert!(!acts(prompt).contains(&Act::Compose), "{prompt:?}");
        assert_ne!(
            route(prompt, ROUTED_CAPABILITIES),
            RoutingOutcome::Routed {
                capability: String::from("write_file")
            },
            "{prompt:?}"
        );
    }
    assert!(
        acts("Write a regex that matches file foo.txt and save it to notes.txt")
            .contains(&Act::Compose)
    );
}

#[test]
fn the_capability_gap_speaks_the_prompt_language() {
    let answer = solve("Напиши приветствие в notes.txt");
    assert_eq!(
        answer.answer,
        "Этот запрос относится к возможности `write_file`, но этот чат-интерфейс не предоставляет нужный инструмент `shell`. Используйте агентский клиент, в котором он есть.\nОпорные элементы запроса, сохранённые для этого клиента: `notes.txt`."
    );
}

/// A guide heading names the task as the user spelled it ("OBS", "Wi-Fi"),
/// not the lowercased, punctuation-folded form the extractor works on.
#[test]
fn a_guide_task_keeps_the_prompt_spelling_in_every_language() {
    for (prompt, normalized, expected) in [
        // English
        (
            "How do I reset my Wi-Fi router?",
            "reset my wi fi router",
            "reset my Wi-Fi router",
        ),
        // Russian
        (
            "Как пользоваться OBS для записи видео с экрана компьютера?",
            "пользоваться obs для записи видео с экрана компьютера",
            "пользоваться OBS для записи видео с экрана компьютера",
        ),
        // Hindi
        ("OBS का उपयोग कैसे करें?", "obs का उपयोग", "OBS का उपयोग"),
        // Chinese
        ("如何 使用 OBS 录屏？", "使用 obs 录屏", "使用 OBS 录屏"),
        // Spanish (español)
        (
            "¿Cómo usar OBS para grabar la pantalla?",
            "usar obs para grabar la pantalla",
            "usar OBS para grabar la pantalla",
        ),
    ] {
        assert_eq!(
            task_in_prompt_casing(prompt, normalized),
            expected,
            "{prompt:?}"
        );
    }
    // A corrected or rewritten task is not in the prompt, so it stays as is.
    assert_eq!(
        task_in_prompt_casing("how to mkae tea", "make tea"),
        "make tea"
    );
    assert_eq!(task_in_prompt_casing("", "make tea"), "make tea");
    // Word joiners stay; any other mark between task words folds to a space,
    // so a template brace is never echoed back (issue #918).
    assert_eq!(
        task_in_prompt_casing("how to {task} it {k}", "task it k"),
        "task it k"
    );
    assert_eq!(
        task_in_prompt_casing("How to set up Wi-Fi on Node.js", "set up wi fi on node js"),
        "set up Wi-Fi on Node.js"
    );
}
