use orbit_core::notes::clean;

#[test]
fn commit_lists_lose_the_noise() {
    let body = "- Merge pull request #64 from a/b (fc8a485)\n\
        - Merge PR 62: desktop video (17a5c25)\n\
        - fix(video): wait and retry a video link refused with 403 (5d729ca)\n\
        - ci: number releases from the update feed (2246174)\n\
        - test: press real clips (ef49fb6)\n\
        - chore(updater): embed the key (1b55f7f)\n\
        - feat: pause all and start all 6c9eee0\n\
        - Full HD may come out as 1824x1026 (1292dc1)";
    assert_eq!(
        clean(body),
        [
            "Wait and retry a video link refused with 403",
            "Pause all and start all",
            "Full HD may come out as 1824x1026",
        ]
    );
}

#[test]
fn pull_request_lists_lose_authors_and_links() {
    let body = "## What's Changed\n\
        * Fix Windows test failures by @someone in https://github.com/o/r/pull/50\n\
        * test: tolerate timers by @someone in https://github.com/o/r/pull/39\n\
        * feat(android): keep the screen awake, see [the docs](https://example.com)\n\n\n\
        **Full Changelog**: https://github.com/o/r/compare/v1.6.8...v1.6.9";
    assert_eq!(
        clean(body),
        [
            "Fix Windows test failures",
            "Keep the screen awake, see the docs"
        ]
    );
}

#[test]
fn nothing_left_says_small_fixes() {
    for body in [
        "",
        "**Full Changelog**: https://x/compare/a...b",
        "- ci: x\n- Merge y",
    ] {
        assert_eq!(clean(body), ["Small fixes."]);
    }
}

#[test]
fn eight_lines_of_written_notes() {
    let sample: serde_json::Value = serde_json::from_str(include_str!(
        "../../../backend/samples/vortexmc-update.json"
    ))
    .unwrap();
    let lines = clean(sample["notes"].as_str().unwrap());
    assert_eq!(lines.len(), 8);
    assert!(lines[0].starts_with("A new look, Skylands: The whole launcher"));
    assert!(lines.iter().all(|l| !l.contains("**") && !l.contains('#')));
}
