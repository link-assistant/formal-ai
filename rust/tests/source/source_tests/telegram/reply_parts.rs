use super::{TELEGRAM_MAX_MESSAGE_LEN, label_telegram_reply_parts};

#[test]
fn long_replies_announce_and_bound_every_part() {
    let source = "é".repeat(22_000);
    let (first, rest) = label_telegram_reply_parts(source.clone());
    let total = rest.len() + 1;
    assert!(total >= 10);
    let label = format!("\n\n[part 1/{total}]");
    let mut rejoined = first
        .strip_suffix(&label)
        .expect("first part label")
        .to_owned();
    assert!(first.len() <= TELEGRAM_MAX_MESSAGE_LEN);
    for (index, part) in rest.iter().enumerate() {
        let label = format!("[part {}/{total}] ", index + 2);
        rejoined.push_str(part.strip_prefix(&label).expect("continuation label"));
        assert!(part.len() <= TELEGRAM_MAX_MESSAGE_LEN);
    }
    assert_eq!(rejoined, source);
    let short = "x".repeat(TELEGRAM_MAX_MESSAGE_LEN);
    assert_eq!(label_telegram_reply_parts(short.clone()), (short, vec![]));
}
