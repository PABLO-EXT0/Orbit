use orbit_core::catalog::{Catalog, Platform};
use serde_json::{json, Value};

const BUILTIN: &str = include_str!("../../../backend/catalog.json");

fn edited(change: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut json: Value = serde_json::from_str(BUILTIN).unwrap();
    change(&mut json);
    serde_json::to_vec(&json).unwrap()
}

fn app<'a>(json: &'a mut Value, id: &str) -> &'a mut Value {
    let apps = json["apps"].as_array_mut().unwrap();
    apps.iter_mut().find(|a| a["id"] == id).unwrap()
}

#[test]
fn the_builtin_list_has_every_app_with_names_and_colours() {
    let catalog = Catalog::builtin();
    assert_eq!(catalog.apps.len(), 12);
    assert!(catalog
        .apps
        .iter()
        .all(|a| !a.name.is_empty() && a.color.len() == 7));
    let ledger = catalog.app("ledger").unwrap();
    assert!(ledger.platforms.contains_key(&Platform::Android));
    assert_eq!(ledger.platforms.len(), 1);
}

#[test]
fn only_version_tags_count() {
    let catalog = Catalog::builtin();
    let version = |id: &str, tag: &str| catalog.app(id).unwrap().version_of_tag(tag);
    assert_eq!(
        version("cueform", "cueform-v0.1.87").as_deref(),
        Some("0.1.87")
    );
    assert_eq!(version("cueform", "cueform-legacy-v0.1.74"), None);
    assert_eq!(version("cueform", "cueform-channel"), None);
    assert_eq!(version("vidsize", "vidsize-channel"), None);
    assert_eq!(version("ledger", "v2.0.112").as_deref(), Some("2.0.112"));
    assert_eq!(
        version("ledger", "v2.0.1.113").as_deref(),
        Some("2.0.1.113")
    );
}

#[test]
fn a_remote_list_wins_only_with_a_higher_serial_and_when_valid() {
    let newer = edited(|j| j["serial"] = json!(10));
    assert_eq!(Catalog::builtin().replaced_by(&newer).serial, 10);
    let same = edited(|j| j["updated"] = json!("2040-01-01"));
    assert_eq!(Catalog::builtin().replaced_by(&same), Catalog::builtin());
    let broken = edited(|j| {
        j["serial"] = json!(11);
        app(j, "ledger")["color"] = json!("red");
    });
    assert_eq!(Catalog::builtin().replaced_by(&broken), Catalog::builtin());
    assert_eq!(Catalog::builtin().replaced_by(b"{"), Catalog::builtin());
}

#[test]
fn unsafe_entries_are_refused() {
    type Change = fn(&mut Value);
    let cases: [(&str, Change); 9] = [
        ("path in id", |j| app(j, "ledger")["id"] = json!("../x")),
        ("twice", |j| app(j, "ledger")["id"] = json!("cueform")),
        ("feed elsewhere", |j| {
            app(j, "ledger")["feed"]["url"] = json!("https://example.com/latest.json")
        }),
        ("another repo", |j| {
            app(j, "ledger")["feed"]["url"] =
                json!("https://github.com/someone/ledger/releases/latest/download/latest.json")
        }),
        ("unknown platform", |j| {
            app(j, "ledger")["platforms"]["ios"] = json!({"kind": "apk"})
        }),
        ("no certificate", |j| {
            app(j, "ledger")["platforms"]["android"]
                .as_object_mut()
                .unwrap()
                .remove("cert_sha256");
        }),
        ("path in key", |j| {
            app(j, "grabbit")["platforms"]["linux-x64"]["key"] = json!("../a")
        }),
        ("no group", |j| app(j, "ledger")["tag"] = json!("^v.*$")),
        ("no colour", |j| {
            app(j, "ledger").as_object_mut().unwrap().remove("color");
        }),
    ];
    for (what, change) in cases {
        assert!(Catalog::parse(&edited(change)).is_err(), "{what}");
    }
}

/// The format release.yml publishes: `tauri signer sign catalog.json`. The key was
/// made for this test and thrown away.
#[test]
fn a_catalog_signed_like_the_release_is_accepted() {
    use orbit_core::verify::minisign;
    let catalog: &[u8] = include_bytes!("data/signed-catalog.json");
    let signature = include_str!("data/signed-catalog.json.sig");
    let key = include_str!("data/test-key.pub");
    // As checked out on Windows the line ends could differ.
    let catalog: Vec<u8> = catalog.iter().copied().filter(|b| *b != b'\r').collect();
    minisign(&catalog, signature, key).unwrap();
    assert_eq!(Catalog::builtin().replaced_by(&catalog).serial, 1000);
    let mut changed = catalog.clone();
    changed.push(b' ');
    assert!(minisign(&changed, signature, key).is_err());
}

#[test]
fn only_a_tauri_feed_may_be_on_the_repositorys_feed_branch() {
    let branch = |repo: &str| {
        format!("https://raw.githubusercontent.com/PABLO-EXT0/{repo}/refs/heads/feed/latest.json")
    };
    let accepted = |id: &str, url: String| {
        Catalog::parse(&edited(|j| app(j, id)["feed"]["url"] = json!(url))).is_ok()
    };
    assert!(accepted("lastgig", branch("Lastgig")));
    assert!(!accepted("lastgig", branch("Boxcar")));
    assert!(!accepted(
        "lastgig",
        branch("Lastgig").replace("/feed/", "/main/")
    ));
    assert!(!accepted("lastgig", format!("{}?x", branch("Lastgig"))));
    assert!(!accepted("ledger", branch("ledger")));
    let not_nsis =
        edited(|j| app(j, "vortexmc")["platforms"]["windows-x64"]["per_machine"] = json!(true));
    assert!(Catalog::parse(&not_nsis).is_err());
}
