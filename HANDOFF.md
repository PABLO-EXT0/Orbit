# Where the build stands (2026-12-23, 12:15 UTC)

Unfinished: not reviewed, not merged, nothing released. PR 1.

## Done (tasks 1 to 9 of PLAN.md)
Scaffold, catalog/feeds/notes, verify/download, interface, Linux/Windows/Android install, commands and jobs, release workflow.
All PR checks passed on 730e208 (Linux, Windows, Android). On Linux the real window showed live feeds, and VortexMC installed and removed in a temp HOME.

## Next
1. Task 11: independent review (Sonnet, fresh), then fixes by a new agent. Look at: verification and download, platform installers, release.yml, remote catalog signature.
2. Merge PR 1 after the review.
3. Trial run of the release workflow (publish=false), which needs release.yml on main.
4. Task 12: 0.1.0. PABLO must approve "Review deployments" before anything reaches the feed.

## Known gaps
- Not run on a real Android or Windows device. Self update, notifications, and update/rollback in the real window are not exercised.
- Tauri latest.json is unsigned, so file signatures do not bind the version. The installed version is checked afterwards.
- No single-instance guard.
- release.yml: the APK certificate is not compared with a pinned value; appimagetool may download unpinned.
- PLAN.md does not list the additions: `update_self`, snapshot `orbit_update`/`system`/`has_previous`, two Android permissions.
- PLAN.md's CI emulator test for Android is not set up, and CI does not run the Kotlin tests.
