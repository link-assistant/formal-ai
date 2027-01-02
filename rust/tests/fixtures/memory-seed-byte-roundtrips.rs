use super::{BundleInfo, export_bundle, export_full_memory, import_full_memory};

#[test]
fn seed_bytes_survive_empty_lines_final_newlines_and_unicode() {
    let cases = [
        "",
        "\n",
        "\n\n",
        "first\n\nλ🙂\r\nlast\n\n",
        "literal \\n and \"quote\"\r\t",
    ];
    for contents in cases {
        let files = [("seed/renamed.lino", contents)];
        let full = export_full_memory(&files, &[], &[], &BundleInfo::default());
        for document in [export_bundle(&files, &[]), full] {
            let transported = document.replace('\n', "\r\n");
            assert_eq!(
                import_full_memory(&transported).seed_files,
                import_full_memory(&document).seed_files,
            );
            assert_eq!(
                import_full_memory(&document).seed_files,
                vec![(String::from("seed/renamed.lino"), String::from(contents))]
            );
        }
    }
}

#[test]
fn legacy_crlf_bundle_stays_readable_without_the_new_encoding_marker() {
    let document = "formal_ai_bundle\r\n  seed_files\r\n    file \"seed/legacy.lino\"\r\n      legacy\r\n        value \"ok\"\r\n  demo_memory\r\n";
    assert_eq!(
        import_full_memory(document).seed_files,
        vec![(
            String::from("seed/legacy.lino"),
            String::from("legacy\n  value \"ok\"")
        )]
    );
}

#[test]
fn browser_memory_fixture_survives_native_logs_and_bundles() {
    use crate::memory::{MemoryEvent, export_links_notation};
    let document = include_str!("memory-multiline.lino");
    let events = [MemoryEvent {
        id: "test".into(),
        role: Some("assistant".into()),
        content: Some("一行目\n二行目\r\n\\n\r\t\"引用\"\\".into()),
        evidence: vec!["a|b\nc".into(), String::new()],
        write_count: 1,
        ..MemoryEvent::default()
    }];
    assert_eq!(export_links_notation(&events), document);
    for wire in [
        document.to_owned(),
        export_bundle(&[], &events),
        export_full_memory(&[], &events, &[], &BundleInfo::default()),
    ] {
        assert_eq!(import_full_memory(&wire).events, events);
        assert_eq!(
            import_full_memory(&wire.replace('\n', "\r\n")).events,
            events
        );
    }
}
