//! The readers against the real feed files in `backend/samples`.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use orbit_core::catalog::{Catalog, CatalogApp, Platform};
use orbit_core::download::{DownloadError, Policy};
use orbit_core::feeds::{self, ApiReply, FeedError, History, Source};

use Platform::{Android, LinuxX64, WindowsX64};

fn sample(name: &str) -> Vec<u8> {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../../backend/samples/");
    let bytes = std::fs::read(format!("{dir}{name}")).unwrap();
    // Git on Windows may check text out with CRLF, and the signatures cover LF.
    // No sample has a CRLF of its own.
    let mut out = Vec::with_capacity(bytes.len());
    for (i, byte) in bytes.iter().enumerate() {
        if !(*byte == b'\r' && bytes.get(i + 1) == Some(&b'\n')) {
            out.push(*byte);
        }
    }
    out
}

fn app(id: &str) -> CatalogApp {
    Catalog::builtin().app(id).unwrap().clone()
}

fn text(name: &str) -> String {
    String::from_utf8(sample(name)).unwrap()
}

/// Answers from the samples. `edit` replaces a file by its name.
#[derive(Default)]
struct Samples {
    /// No feed branch: the app is not released.
    unreleased: bool,
    edit: BTreeMap<&'static str, Vec<u8>>,
    size: Option<u64>,
    api: Option<&'static str>,
}

impl Source for Samples {
    async fn small(&self, repo: &str, url: &str, _max: usize) -> Result<Vec<u8>, FeedError> {
        let id = match repo.rsplit('/').next().unwrap() {
            "VortexMC-releases" => "vortexmc",
            "Lastgig" => "lastgig",
            "Boxcar" => "boxcar",
            "Sleeve" => "sleeve",
            "Underpass" => "underpass",
            "Backseat" => "backseat",
            "YardShift" => "yardshift",
            "Spool" => "spool",
            other => other,
        };
        if self.unreleased {
            return Err(DownloadError::Status(404).into());
        }
        let file = url.rsplit('/').next().unwrap();
        let name = match file {
            "latest.json" => format!("{id}-latest.json"),
            _ => format!("{id}-{file}"),
        };
        if file.starts_with("SHA256SUMS") {
            assert!(url.contains("/releases/download/v1.6.9/"), "{url}");
        }
        Ok(match self.edit.get(name.as_str()) {
            Some(bytes) => bytes.clone(),
            None => sample(&name),
        })
    }

    async fn size(&self, _repo: &str, _url: &str) -> Result<u64, FeedError> {
        Ok(self.size.unwrap_or(1234))
    }

    async fn latest(&self, repo: &str) -> Result<String, FeedError> {
        Ok(format!("https://github.com/{repo}/releases/tag/v1.6.9"))
    }

    async fn api(&self, _url: &str, etag: Option<&str>) -> Result<Option<ApiReply>, FeedError> {
        Ok(match (etag, self.api) {
            (Some("\"1\""), _) => None,
            (_, body) => Some(ApiReply {
                etag: Some("\"1\"".into()),
                body: body.unwrap_or("[]").into(),
            }),
        })
    }
}

#[tokio::test]
async fn every_app_reads_on_every_platform() {
    let catalog = Catalog::builtin();
    let seen = BTreeMap::new();
    let mut found = Vec::new();
    for platform in [LinuxX64, WindowsX64, Android] {
        for (id, result) in feeds::check_all(&Samples::default(), &catalog, platform, &seen).await {
            let release = result.unwrap_or_else(|e| panic!("{id} {platform:?}: {e}"));
            assert!(release.file.size.unwrap() > 0);
            assert!(release.file.sha256.is_some() || release.file.signature.is_some());
            found.push(format!("{id} {}", release.version));
        }
    }
    found.sort();
    found.dedup();
    assert_eq!(
        found,
        [
            "backseat 0.1.0",
            "boxcar 0.1.0",
            "cueform 0.1.87",
            "grabbit 1.6.9",
            "lastgig 0.1.0",
            "ledger 2.0.112",
            "sleeve 0.5.0",
            "spool 0.4.6",
            "underpass 0.4.0",
            "vidsize 0.1.10",
            "vortexmc 1.3.4",
            "yardshift 0.1.0"
        ]
    );
}

#[tokio::test]
async fn the_fields_come_through() {
    let source = Samples::default();
    let v = feeds::read(&source, &app("vortexmc"), LinuxX64, None)
        .await
        .unwrap();
    assert_eq!(v.date.as_deref(), Some("2026-12-22"));
    assert_eq!(v.file.size, Some(33163768));
    assert!(v
        .file
        .url
        .ends_with("/download/v1.3.4/VortexMC-1.3.4-x86_64.AppImage"));
    let c = feeds::read(&source, &app("cueform"), Android, None)
        .await
        .unwrap();
    assert_eq!(c.file.signature, None, "an empty signature is no signature");
    assert!(c.file.sha256.is_some());
    let g = feeds::read(&source, &app("grabbit"), Android, None)
        .await
        .unwrap();
    assert!(g.file.sha256.unwrap().starts_with("e1164362"));
}

fn edited(name: &'static str, from: &str, to: &str) -> Samples {
    let changed = text(name).replace(from, to);
    assert_ne!(changed, text(name), "{from}");
    Samples {
        edit: BTreeMap::from([(name, changed.into_bytes())]),
        ..Default::default()
    }
}

#[tokio::test]
async fn a_changed_signed_feed_is_refused() {
    let source = edited("vortexmc-update.json", "1.3.4", "1.3.5");
    let got = feeds::read(&source, &app("vortexmc"), LinuxX64, None).await;
    assert!(matches!(got, Err(FeedError::Proof(_))), "{got:?}");
    let source = edited("grabbit-SHA256SUMS", "e1164362", "f1164362");
    let got = feeds::read(&source, &app("grabbit"), Android, None).await;
    assert!(matches!(got, Err(FeedError::Proof(_))), "{got:?}");
}

#[tokio::test]
async fn missing_proofs_are_refused() {
    let feed = text("cueform-latest.json");
    let sha = "13bcc334c1104bf503f94a786cdb39b4a3173bdc93aa6fdae3526cf5255ccfec";
    let source = edited("cueform-latest.json", sha, "");
    let got = feeds::read(&source, &app("cueform"), Android, None).await;
    assert!(matches!(got, Err(FeedError::Proof(_))), "{got:?}");

    let start = feed.find("\"signature\": \"").unwrap() + 14;
    let signature = &feed[start..start + feed[start..].find('"').unwrap()];
    let source = edited("cueform-latest.json", signature, "");
    let got = feeds::read(&source, &app("cueform"), LinuxX64, None).await;
    assert!(matches!(got, Err(FeedError::Proof(_))), "{got:?}");

    let source = edited("ledger-latest.json", "\"sha256\":\"fd", "\"sha256\":\"zz");
    let got = feeds::read(&source, &app("ledger"), Android, None).await;
    assert!(matches!(got, Err(FeedError::Proof(_))), "{got:?}");
}

#[tokio::test]
async fn files_outside_the_apps_releases_are_refused() {
    let own = "https://github.com/PABLO-EXT0/ledger/releases/latest/download/";
    for elsewhere in [
        "https://example.com/",
        "http://github.com/PABLO-EXT0/ledger/releases/latest/download/",
        "https://github.com/someone/ledger/releases/latest/download/",
        "https://github.com.example.com/PABLO-EXT0/ledger/releases/latest/download/",
        "https://github.com/PABLO-EXT0/ledger/releases/download/../../../x/",
        "https://github.com/PABLO-EXT0/ledger/releases/download/%2e%2e%2f/",
        "https://user@github.com/PABLO-EXT0/ledger/releases/latest/download/",
    ] {
        let source = edited("ledger-latest.json", own, elsewhere);
        let got = feeds::read(&source, &app("ledger"), Android, None).await;
        assert!(
            matches!(got, Err(FeedError::Outside)),
            "{elsewhere} {got:?}"
        );
    }
}

#[tokio::test]
async fn older_versions_big_files_and_other_platforms_are_refused() {
    let source = Samples::default();
    let got = feeds::read(&source, &app("vidsize"), Android, Some("0.1.11")).await;
    assert!(matches!(got, Err(FeedError::Older { .. })), "{got:?}");
    let same = feeds::read(&source, &app("vidsize"), Android, Some("0.1.10")).await;
    assert!(same.is_ok());
    let got = feeds::read(&source, &app("ledger"), LinuxX64, None).await;
    assert!(matches!(got, Err(FeedError::Platform)), "{got:?}");
    let big = Samples {
        size: Some(600_000_001),
        ..Default::default()
    };
    let got = feeds::read(&big, &app("ledger"), Android, None).await;
    assert!(matches!(got, Err(FeedError::TooLarge)), "{got:?}");
}

#[test]
fn ledger_is_ordered_by_its_version_code() {
    let ledger = app("ledger").feed;
    assert_eq!(
        feeds::compare(&ledger, "2.0.1.113", "2.0.112"),
        Ordering::Greater
    );
    let other = app("vidsize").feed;
    assert_eq!(feeds::compare(&other, "0.1.10", "0.1.9"), Ordering::Greater);
}

#[tokio::test]
async fn history_is_filtered_sorted_and_cached() {
    let source = Samples {
        api: Some(
            r#"[
            {"tag_name":"cueform-v0.1.9","published_at":"2026-01-01T00:00:00Z","body":"- feat: nine"},
            {"tag_name":"cueform-legacy-v0.1.99","body":"no"},
            {"tag_name":"cueform-channel","prerelease":true,"body":"no"},
            {"tag_name":"cueform-v0.1.88","body":"not offered yet"},
            {"tag_name":"cueform-v0.1.90","draft":true},
            {"tag_name":"cueform-v0.1.87","published_at":"2026-12-22T14:06:15Z","body":"x"},
            {"tag_name":"cueform-v0.1.86","body":null}
        ]"#,
        ),
        ..Default::default()
    };
    let cueform = app("cueform");
    let history = feeds::history(&source, &cueform, None).await.unwrap();
    let versions: Vec<_> = history.releases.iter().map(|r| &r.version).collect();
    assert_eq!(versions, ["0.1.88", "0.1.87", "0.1.86", "0.1.9"]);
    let again = feeds::history(&source, &cueform, Some(&history))
        .await
        .unwrap();
    assert_eq!(again, history);

    let latest = feeds::read(&source, &cueform, LinuxX64, None)
        .await
        .unwrap();
    let shown = feeds::releases(&cueform, &latest, &history.releases);
    let versions: Vec<_> = shown.iter().map(|r| r.version.as_str()).collect();
    assert_eq!(versions, ["0.1.87", "0.1.86", "0.1.9"]);
    assert_eq!(shown[1].notes, ["Small fixes."]);
    assert_eq!(History::default().releases, []);
}

#[tokio::test]
async fn feed_branches_and_signed_names() {
    for id in [
        "lastgig",
        "boxcar",
        "sleeve",
        "underpass",
        "backseat",
        "yardshift",
        "spool",
    ] {
        let app = app(id);
        for platform in app.platforms.keys().copied() {
            let r = feeds::read(&Samples::default(), &app, platform, None)
                .await
                .unwrap();
            // Underpass tags its releases with the version alone.
            let prefix = if id == "underpass" {
                String::new()
            } else {
                format!("{id}-")
            };
            let folder = format!("/releases/download/{prefix}v{}/", r.version);
            assert!(r.file.url.contains(&folder));
            // The trusted comment names the file and version, as Orbit requires.
            let text = base64_decode(r.file.signature.as_deref().unwrap());
            let comment = text
                .lines()
                .find_map(|l| l.strip_prefix("trusted comment: "))
                .unwrap();
            assert!(orbit_core::verify::names(comment, &r.file.url, &r.version));
        }
    }
    let unreleased = Samples {
        unreleased: true,
        ..Default::default()
    };
    let got = feeds::read(&unreleased, &app("boxcar"), Android, None).await;
    assert!(matches!(got, Err(FeedError::Unreleased)), "{got:?}");
    let app = app("lastgig");
    // A file on the feed branch is never something to install.
    let source = edited(
        "lastgig-latest.json",
        "https://github.com/PABLO-EXT0/Lastgig/releases/download/lastgig-v0.1.0/",
        "https://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/heads/feed/",
    );
    let got = feeds::read(&source, &app, LinuxX64, None).await;
    assert!(matches!(got, Err(FeedError::Outside)), "{got:?}");
}

#[test]
fn the_raw_host_is_for_this_repositorys_feed_branch_only() {
    let refused = |url: &str| {
        let policy = Policy::feed_branch("PABLO-EXT0/Lastgig").unwrap();
        let files = orbit_core::download::Downloader::new("unused").unwrap();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        matches!(
            runtime.block_on(files.get_small(url, &policy, 10)),
            Err(DownloadError::Refused)
        )
    };
    for url in [
        "https://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/heads/main/latest.json",
        "https://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/tags/feed/latest.json",
        "https://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/heads/feed/../main/latest.json",
        "https://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/heads/feed%2f..%2fmain/x",
        "https://raw.githubusercontent.com/someone/Lastgig/refs/heads/feed/latest.json",
        "https://raw.githubusercontent.com.example.com/PABLO-EXT0/Lastgig/refs/heads/feed/latest.json",
        "http://raw.githubusercontent.com/PABLO-EXT0/Lastgig/refs/heads/feed/latest.json",
    ] {
        assert!(refused(url), "{url}");
    }
}

fn base64_decode(text: &str) -> String {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(text)
        .unwrap();
    String::from_utf8(bytes).unwrap()
}

#[test]
fn a_kept_history_spares_github_only_when_it_has_the_newest_release() {
    let mut history = orbit_core::feeds::History::default();
    assert!(!history.covers("1.0.0"));
    history.releases.push(orbit_core::types::Release {
        version: "1.0.0".into(),
        date: None,
        notes: Vec::new(),
    });
    // Without its file digest an installed AppImage would not be recognised.
    assert!(!history.covers("1.0.0"));
    history.digests.insert("ab".into(), "1.0.0".into());
    assert!(history.covers("1.0.0"));
    assert!(!history.covers("1.0.1"));
}
