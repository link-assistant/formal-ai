//! Issue #1668: links are printed the way a reader types them — decoded
//! rather than percent-escaped — and Creative Commons deeds without their
//! trailing slash. The JS twin is
//! `rust/tests/web/issue-1668/readable-links.test.mjs`.

use formal_ai::protocol::readable_url::{readable_url, readable_urls};

#[test]
fn decodes_non_ascii_path_segments() {
    assert_eq!(
        readable_url(
            "https://ru.wikihow.com/%D1%85%D0%BE%D1%80%D0%BE%D1%88%D0%BE-%D0%BF%D0%BE%D0%BA%D0%B0%D0%BA%D0%B0%D1%82%D1%8C"
        ),
        "https://ru.wikihow.com/хорошо-покакать"
    );
}

#[test]
fn keeps_ascii_escapes_and_invalid_sequences() {
    assert_eq!(
        readable_url("https://x.org/a%20b%28c%29%2F?q=%D0"),
        "https://x.org/a%20b%28c%29%2F?q=%D0"
    );
    assert_eq!(readable_url("https://x.org/%FF%FE"), "https://x.org/%FF%FE");
}

#[test]
fn cites_creative_commons_deeds_without_the_trailing_slash() {
    assert_eq!(
        readable_urls("(CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0/)"),
        "(CC BY-NC-SA 3.0: https://creativecommons.org/licenses/by-nc-sa/3.0)"
    );
    assert_eq!(
        readable_urls("https://creativecommons.org/about/"),
        "https://creativecommons.org/about/"
    );
}

#[test]
fn rewrites_prose_but_not_code() {
    let text = "See https://ru.wikipedia.org/wiki/%D0%9E%D1%82 and [x](https://ru.wikipedia.org/wiki/%D0%9E%D1%82).\n`https://a.org/%D0%9E`\n```\nhttps://a.org/%D0%9E\n```\n";
    assert_eq!(
        readable_urls(text),
        "See https://ru.wikipedia.org/wiki/От and [x](https://ru.wikipedia.org/wiki/От).\n`https://a.org/%D0%9E`\n```\nhttps://a.org/%D0%9E\n```\n"
    );
}
