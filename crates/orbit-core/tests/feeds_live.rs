//! The real feeds, to compare with `python3 tools/check_feeds.py`:
//! `cargo test -p orbit-core --test feeds_live -- --ignored --nocapture`

use std::collections::BTreeMap;

use orbit_core::catalog::{Catalog, Platform};
use orbit_core::feeds::{self, FeedError, Net};

#[tokio::test]
#[ignore = "needs the network"]
async fn live_feeds() {
    let net = Net::new().unwrap();
    let catalog = Catalog::builtin();
    let mut failed = false;
    for platform in [Platform::LinuxX64, Platform::WindowsX64, Platform::Android] {
        for (id, result) in feeds::check_all(&net, &catalog, platform, &BTreeMap::new()).await {
            match result {
                Ok(r) => println!(
                    "{id:9} {:9} {platform:?} {:.1} MB {}",
                    r.version,
                    r.file.size.unwrap() as f64 / 1e6,
                    r.file.url.rsplit('/').next().unwrap()
                ),
                Err(FeedError::Unreleased) => println!("{id:9} {platform:?} not released yet"),
                Err(e) => {
                    println!("{id:9} {platform:?} FAILED: {e}");
                    failed = true;
                }
            }
        }
    }
    for app in &catalog.apps {
        match feeds::history(&net, app, None).await {
            Ok(h) => {
                let versions: Vec<_> = h.releases.iter().map(|r| r.version.as_str()).collect();
                println!("{:9} history {versions:?}", app.id);
                println!("          {:?}", h.releases.first().map(|r| &r.notes));
            }
            Err(e) => println!("{:9} history FAILED: {e}", app.id),
        }
    }
    assert!(!failed);
}
