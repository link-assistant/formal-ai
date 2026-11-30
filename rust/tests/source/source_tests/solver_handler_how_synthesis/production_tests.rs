use super::source_cache_directory;

#[test]
fn procedure_uses_the_public_source_cache_override() {
    let override_path = "isolated/procedural-captures";
    temp_env::with_var("FORMAL_AI_SOURCE_CACHE_DIR", Some(override_path), || {
        assert_eq!(source_cache_directory(), override_path);
    });
    // Issue #1654: without the override, captures go to the per-user runtime
    // root, never to a `data` directory in the caller's working directory.
    temp_env::with_vars(
        [
            ("FORMAL_AI_SOURCE_CACHE_DIR", None::<&str>),
            ("FORMAL_AI_CACHE_DIR", Some("/isolated/runtime-cache")),
        ],
        || {
            assert_eq!(source_cache_directory(), "/isolated/runtime-cache");
        },
    );
}
