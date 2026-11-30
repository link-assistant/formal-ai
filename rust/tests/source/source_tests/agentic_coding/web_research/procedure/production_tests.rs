//! Issue #1654: the numbered steps a client-fetched page yields.
use super::numbered_items;

#[test]
fn numbered_items_reads_an_inline_list_in_order() {
    let items = numbered_items("intro 1. first 2) second 13 steps 3. third");
    assert_eq!(items, ["first", "second 13 steps", "third"]);
}
