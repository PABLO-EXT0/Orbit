//! One reader per feed kind (vortexmc, tauri, sums, ledger). Each returns a
//! [`crate::types::FeedRelease`]. See "Backend" in PLAN.md for what to refuse.
//!
//! [`read`] checks one app, [`check_all`] every app at once, [`history`] asks GitHub
//! for the older releases. All of them go through a [`Source`]; the app uses [`Net`].

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::future::Future;
use std::time::Duration;

use futures_util::future::join_all;
use reqwest::{header, StatusCode, Url};
use serde::{Deserialize, Serialize};

use crate::catalog::{is_sha256, safe_name, Catalog, CatalogApp, Feed, Platform, PlatformSpec};
use crate::download::{DownloadError, Downloader, Policy, MAX_SIZE};
use crate::notes;
use crate::types::{FeedRelease, Release, ReleaseFile};
use crate::verify::{self, Proof, VerifyError};

/// Feeds, signatures and checksum lists are a few KB.
const MAX_FEED: usize = 256 * 1024;
/// Thirty releases with their assets.
const MAX_API: usize = 4 * 1024 * 1024;
/// Releases shown per app.
const SHOWN: usize = 5;

#[derive(Debug, thiserror::Error)]
pub enum FeedError {
    #[error(transparent)]
    Fetch(#[from] DownloadError),
    #[error("the connection failed: {0}")]
    Network(#[from] reqwest::Error),
    #[error("GitHub answered {0}")]
    Status(u16),
    /// The API's limit for people who are not signed in: 60 requests an hour.
    #[error("GitHub's limit of 60 requests an hour is reached")]
    Limited {
        /// Unix seconds when it starts again, if GitHub said.
        reset: Option<i64>,
    },
    #[error("the release information cannot be read: {0}")]
    Format(String),
    #[error("the proof that the release is genuine is bad or missing: {0}")]
    Proof(#[from] VerifyError),
    #[error("refused a file outside the app's own releases")]
    Outside,
    #[error("the file is larger than 600 MB")]
    TooLarge,
    #[error("this app has no release for this device")]
    Platform,
    #[error("this app has not been released yet")]
    Unreleased,
    #[error("refused version {found}, which is older than {seen} seen before")]
    Older { found: String, seen: String },
}

fn format_error(why: impl ToString) -> FeedError {
    FeedError::Format(why.to_string())
}

// ---------------------------------------------------------------- versions, URLs

/// Two to four numbers with dots. Versions end up in URLs and file names.
pub fn is_version(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    (2..=4).contains(&parts.len())
        && parts.iter().all(|p| {
            !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()) && p.parse::<u64>().is_ok()
        })
}

/// Which of two versions of an app is newer. Ledger writes `versionName.versionCode`,
/// and only the code at the end counts: `2.0.1.113` is newer than `2.0.112`.
pub fn compare(feed: &Feed, a: &str, b: &str) -> Ordering {
    let key = |version: &str| {
        let mut numbers: Vec<u64> = version.split('.').map(|p| p.parse().unwrap_or(0)).collect();
        if matches!(feed, Feed::Ledger { .. }) {
            numbers = numbers.split_off(numbers.len() - 1);
        }
        numbers.resize(4, 0);
        numbers
    };
    key(a).cmp(&key(b))
}

/// A file or feed of `repo`'s own releases on github.com, over HTTPS.
pub fn url_in_repo(url: &str, repo: &str) -> bool {
    let Ok(url) = Url::parse(url) else {
        return false;
    };
    let path = url.path().to_ascii_lowercase();
    let releases = format!("/{}/releases/", repo.to_ascii_lowercase());
    url.scheme() == "https"
        && url.host_str() == Some("github.com")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && !path.contains('%')
        && path.strip_prefix(&releases).is_some_and(|rest| {
            rest.starts_with("download/") || rest.starts_with("latest/download/")
        })
}

/// The one address outside GitHub's releases that a feed may have: `latest.json`
/// on the repository's own `feed` branch, which only its release workflow writes.
pub fn feed_branch_url(repo: &str) -> String {
    feed_branch_file(repo, "latest.json")
}

/// A file on that branch. Orbit keeps its signed app list there too.
pub fn feed_branch_file(repo: &str, name: &str) -> String {
    format!("https://raw.githubusercontent.com/{repo}/refs/heads/feed/{name}")
}

fn date_of(text: &str) -> Option<String> {
    let date = text.get(..10)?;
    date.bytes()
        .enumerate()
        .all(|(i, b)| match i {
            4 | 7 => b == b'-',
            _ => b.is_ascii_digit(),
        })
        .then(|| date.to_string())
}

// ---------------------------------------------------------------- readers

fn spec(app: &CatalogApp, platform: Platform) -> Result<&PlatformSpec, FeedError> {
    app.platforms.get(&platform).ok_or(FeedError::Platform)
}

/// The refusals every reader shares.
fn finish(app: &CatalogApp, release: FeedRelease) -> Result<FeedRelease, FeedError> {
    if !is_version(&release.version) {
        return Err(format_error("bad version number"));
    }
    if !url_in_repo(&release.file.url, &app.repo) {
        return Err(FeedError::Outside);
    }
    if release.file.size.is_some_and(|s| s > MAX_SIZE) {
        return Err(FeedError::TooLarge);
    }
    let key = match &app.feed {
        Feed::Tauri { minisign, .. } => Some(minisign.as_str()),
        _ => None,
    };
    Proof::of(&release.file, key)?;
    Ok(release)
}

#[derive(Deserialize)]
struct VortexFeed {
    format: String,
    version: String,
    released: Option<String>,
    #[serde(default)]
    notes: String,
    assets: BTreeMap<String, VortexAsset>,
}

#[derive(Deserialize)]
struct VortexAsset {
    name: String,
    size: u64,
    sha256: String,
}

/// `update.json`: the Ed25519 signature covers the whole feed.
pub fn parse_vortexmc(
    app: &CatalogApp,
    platform: Platform,
    feed: &[u8],
    signature: &[u8],
) -> Result<FeedRelease, FeedError> {
    let Feed::Vortexmc { ed25519, .. } = &app.feed else {
        return Err(format_error("wrong feed kind"));
    };
    let signature = std::str::from_utf8(signature).map_err(|_| VerifyError::BadSignature)?;
    verify::ed25519(feed, signature, ed25519)?;
    let mut json: VortexFeed = serde_json::from_slice(feed).map_err(format_error)?;
    if json.format != "vortexmc-update" || !is_version(&json.version) {
        return Err(format_error("not a VortexMC update"));
    }
    let key = spec(app, platform)?.key.as_deref().unwrap_or_default();
    let asset = json.assets.remove(key).ok_or(FeedError::Platform)?;
    if !safe_name(&asset.name) || !is_sha256(&asset.sha256) {
        return Err(VerifyError::BadSha256.into());
    }
    let url = format!(
        "https://github.com/{}/releases/download/v{}/{}",
        app.repo, json.version, asset.name
    );
    finish(
        app,
        FeedRelease {
            version: json.version,
            date: json.released.as_deref().and_then(date_of),
            notes: notes::clean(&json.notes),
            file: ReleaseFile {
                url,
                size: Some(asset.size),
                sha256: Some(asset.sha256.to_ascii_lowercase()),
                signature: None,
            },
        },
    )
}

#[derive(Deserialize)]
struct TauriFeed {
    version: String,
    #[serde(default)]
    notes: String,
    pub_date: Option<String>,
    platforms: BTreeMap<String, TauriFile>,
}

#[derive(Deserialize)]
struct TauriFile {
    url: String,
    #[serde(default)]
    signature: String,
    sha256: Option<String>,
}

/// Tauri's `latest.json`. The signatures are checked against the file after download.
pub fn parse_tauri(
    app: &CatalogApp,
    platform: Platform,
    feed: &[u8],
) -> Result<FeedRelease, FeedError> {
    let mut json: TauriFeed = serde_json::from_slice(feed).map_err(format_error)?;
    let key = spec(app, platform)?.key.as_deref().unwrap_or_default();
    let file = json.platforms.remove(key).ok_or(FeedError::Platform)?;
    let signature = Some(file.signature).filter(|s| !s.is_empty());
    // Only Android has a second check (the certificate) to fall back on.
    if signature.is_none() && platform != Platform::Android {
        return Err(VerifyError::NoProof.into());
    }
    finish(
        app,
        FeedRelease {
            version: json.version,
            date: json.pub_date.as_deref().and_then(date_of),
            notes: notes::clean(&json.notes),
            file: ReleaseFile {
                url: file.url,
                size: None,
                sha256: file.sha256.filter(|s| !s.is_empty()),
                signature,
            },
        },
    )
}

/// Grabbit's `SHA256SUMS` of the release tagged `tag`, with its RSA signature.
pub fn parse_sums(
    app: &CatalogApp,
    platform: Platform,
    tag: &str,
    list: &[u8],
    signature: &[u8],
) -> Result<FeedRelease, FeedError> {
    let Feed::Sums {
        rsa_modulus,
        rsa_exponent,
        ..
    } = &app.feed
    else {
        return Err(format_error("wrong feed kind"));
    };
    verify::rsa_sha256(list, signature, rsa_modulus, *rsa_exponent)?;
    let version = app
        .version_of_tag(tag)
        .ok_or_else(|| format_error("the newest release is not a version"))?;
    let name = spec(app, platform)?.key.as_deref().unwrap_or_default();
    let list = std::str::from_utf8(list).map_err(format_error)?;
    let sha256 = verify::sum_for(list, name).ok_or(VerifyError::BadSha256)?;
    let url = format!(
        "https://github.com/{}/releases/download/{tag}/{name}",
        app.repo
    );
    finish(
        app,
        FeedRelease {
            version,
            date: None,
            notes: Vec::new(),
            file: ReleaseFile {
                url,
                size: None,
                sha256: Some(sha256),
                signature: None,
            },
        },
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LedgerFeed {
    version_name: String,
    version_code: u64,
    apk: String,
    sha256: String,
}

/// Ledger's `latest.json`: a sha256, and on the device the certificate.
pub fn parse_ledger(
    app: &CatalogApp,
    platform: Platform,
    feed: &[u8],
) -> Result<FeedRelease, FeedError> {
    spec(app, platform)?;
    let json: LedgerFeed = serde_json::from_slice(feed).map_err(format_error)?;
    if !is_sha256(&json.sha256) {
        return Err(VerifyError::BadSha256.into());
    }
    finish(
        app,
        FeedRelease {
            version: format!("{}.{}", json.version_name, json.version_code),
            date: None,
            notes: Vec::new(),
            file: ReleaseFile {
                url: json.apk,
                size: None,
                sha256: Some(json.sha256.to_ascii_lowercase()),
                signature: None,
            },
        },
    )
}

// ---------------------------------------------------------------- fetching

/// An answer from GitHub's API that had changed.
#[derive(Debug, Clone)]
pub struct ApiReply {
    pub etag: Option<String>,
    pub body: Vec<u8>,
}

/// Where the readers get their bytes. Tests answer from `backend/samples`.
pub trait Source: Sync {
    /// A feed or signature of `repo`, at most `max` bytes.
    fn small(
        &self,
        repo: &str,
        url: &str,
        max: usize,
    ) -> impl Future<Output = Result<Vec<u8>, FeedError>> + Send;
    /// The size of a release file, without downloading it.
    fn size(&self, repo: &str, url: &str) -> impl Future<Output = Result<u64, FeedError>> + Send;
    /// Where `/releases/latest` redirects to.
    fn latest(&self, repo: &str) -> impl Future<Output = Result<String, FeedError>> + Send;
    /// GitHub's API. `None` means unchanged since `etag`.
    fn api(
        &self,
        url: &str,
        etag: Option<&str>,
    ) -> impl Future<Output = Result<Option<ApiReply>, FeedError>> + Send;
}

/// The real [`Source`].
pub struct Net {
    files: Downloader,
    /// Follows no redirects.
    client: reqwest::Client,
}

impl Net {
    pub fn new() -> Result<Self, FeedError> {
        let client = reqwest::Client::builder()
            .user_agent("Orbit")
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(60))
            .build()?;
        // Only `get_small` and `remote_size` are used, which write nothing.
        let files = Downloader::new(std::path::PathBuf::new())?;
        Ok(Self { files, client })
    }
}

impl Source for Net {
    async fn small(&self, repo: &str, url: &str, max: usize) -> Result<Vec<u8>, FeedError> {
        // The policy refuses anything that leaves the branch, redirects included.
        let policy = if url.starts_with(&feed_branch_file(repo, "")) {
            Policy::feed_branch(repo)?
        } else {
            Policy::github(repo)?
        };
        Ok(self.files.get_small(url, &policy, max).await?)
    }

    async fn size(&self, repo: &str, url: &str) -> Result<u64, FeedError> {
        let policy = Policy::github(repo)?;
        Ok(self.files.remote_size(url, &policy).await?)
    }

    async fn latest(&self, repo: &str) -> Result<String, FeedError> {
        let url = format!("https://github.com/{repo}/releases/latest");
        let response = self.client.get(url).send().await?;
        response
            .headers()
            .get(header::LOCATION)
            .and_then(|l| l.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| FeedError::Status(response.status().as_u16()))
    }

    async fn api(&self, url: &str, etag: Option<&str>) -> Result<Option<ApiReply>, FeedError> {
        let mut request = self
            .client
            .get(url)
            .header(header::ACCEPT, "application/vnd.github+json");
        if let Some(etag) = etag {
            request = request.header(header::IF_NONE_MATCH, etag);
        }
        let mut response = request.send().await?;
        match response.status() {
            StatusCode::NOT_MODIFIED if etag.is_some() => return Ok(None),
            StatusCode::OK => {}
            status => {
                let header = |name| response.headers().get(name).and_then(|v| v.to_str().ok());
                let spent = header("x-ratelimit-remaining") == Some("0");
                return Err(match status {
                    StatusCode::FORBIDDEN if spent => FeedError::Limited {
                        reset: header("x-ratelimit-reset").and_then(|t| t.parse().ok()),
                    },
                    StatusCode::TOO_MANY_REQUESTS => FeedError::Limited { reset: None },
                    _ => FeedError::Status(status.as_u16()),
                });
            }
        }
        let etag = response
            .headers()
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            if chunk.len() > MAX_API - body.len() {
                return Err(FeedError::TooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Some(ApiReply { etag, body }))
    }
}

/// The newest release of one app for one device, with its size.
/// `seen` is the newest version Orbit has seen before: anything older is refused.
pub async fn read(
    source: &impl Source,
    app: &CatalogApp,
    platform: Platform,
    seen: Option<&str>,
) -> Result<FeedRelease, FeedError> {
    spec(app, platform)?;
    let repo = app.repo.as_str();
    let get = |url: String| async move { source.small(repo, &url, MAX_FEED).await };
    let mut release = match &app.feed {
        Feed::Vortexmc {
            url, signature_url, ..
        } => {
            let feed = get(url.clone()).await?;
            let signature = get(signature_url.clone()).await?;
            parse_vortexmc(app, platform, &feed, &signature)?
        }
        Feed::Tauri { url, .. } => {
            let feed = get(url.clone()).await.map_err(|error| match error {
                // The branch is made by the first release.
                FeedError::Fetch(DownloadError::Status(404)) if *url == feed_branch_url(repo) => {
                    FeedError::Unreleased
                }
                other => other,
            })?;
            parse_tauri(app, platform, &feed)?
        }
        Feed::Ledger { url } => parse_ledger(app, platform, &get(url.clone()).await?)?,
        Feed::Sums {
            url, signature_url, ..
        } => {
            let location = source.latest(repo).await?;
            let tag = location.rsplit('/').next().unwrap_or_default().to_string();
            if app.version_of_tag(&tag).is_none() {
                return Err(format_error("the newest release is not a version"));
            }
            // Take the list from that tag, so a release made meanwhile cannot mix in.
            let pin = |url: &str| {
                url.replace(
                    "/releases/latest/download/",
                    &format!("/releases/download/{tag}/"),
                )
            };
            let list = get(pin(url)).await?;
            let signature = get(pin(signature_url)).await?;
            parse_sums(app, platform, &tag, &list, &signature)?
        }
    };
    if let Some(seen) = seen {
        if compare(&app.feed, &release.version, seen) == Ordering::Less {
            return Err(FeedError::Older {
                found: release.version,
                seen: seen.to_string(),
            });
        }
    }
    if release.file.size.is_none() {
        let size = source.size(repo, &release.file.url).await?;
        if size > MAX_SIZE {
            return Err(FeedError::TooLarge);
        }
        release.file.size = Some(size);
    }
    Ok(release)
}

/// Every app made for this device, all at once. One failure does not hide the others.
/// `seen` maps app ids to the newest version seen.
pub async fn check_all<'a>(
    source: &impl Source,
    catalog: &'a Catalog,
    platform: Platform,
    seen: &BTreeMap<String, String>,
) -> Vec<(&'a str, Result<FeedRelease, FeedError>)> {
    let apps = catalog
        .apps
        .iter()
        .filter(|app| app.platforms.contains_key(&platform));
    join_all(apps.map(|app| async move {
        let seen = seen.get(&app.id).map(String::as_str);
        (app.id.as_str(), read(source, app, platform, seen).await)
    }))
    .await
}

// ---------------------------------------------------------------- history

/// The older releases of an app. Keep it between starts: its ETag spares the
/// download of an unchanged answer, which still counts against GitHub's 60 calls
/// an hour, as Orbit does not sign in.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct History {
    pub etag: Option<String>,
    /// Newest first.
    pub releases: Vec<Release>,
    /// GitHub's sha256 of each release file, to the version it belongs to. An
    /// AppImage carries no version, so this is how an installed one is recognised.
    #[serde(default)]
    pub digests: BTreeMap<String, String>,
}

impl History {
    /// Whether this already has `version`'s notes and file digests, so that
    /// GitHub need not be asked again.
    pub fn covers(&self, version: &str) -> bool {
        self.releases.iter().any(|r| r.version == version)
            && self.digests.values().any(|v| v == version)
    }
}

#[derive(Deserialize)]
struct ApiRelease {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    published_at: Option<String>,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<ApiAsset>,
}

#[derive(Deserialize)]
struct ApiAsset {
    digest: Option<String>,
}

/// Every published release's file digests.
fn parse_digests(app: &CatalogApp, body: &[u8]) -> Result<BTreeMap<String, String>, FeedError> {
    let list: Vec<ApiRelease> = serde_json::from_slice(body).map_err(format_error)?;
    let mut digests = BTreeMap::new();
    for release in list.into_iter().filter(|r| !r.draft && !r.prerelease) {
        let Some(version) = app.version_of_tag(&release.tag_name) else {
            continue;
        };
        for asset in release.assets {
            let digest = asset.digest.as_deref();
            if let Some(sha) = digest.and_then(|d| d.strip_prefix("sha256:")) {
                if is_sha256(sha) {
                    digests.insert(sha.to_ascii_lowercase(), version.clone());
                }
            }
        }
    }
    Ok(digests)
}

/// Turns the API's release list into versions: only tags that match the catalog's
/// pattern, sorted by number.
pub fn parse_history(app: &CatalogApp, body: &[u8]) -> Result<Vec<Release>, FeedError> {
    let list: Vec<ApiRelease> = serde_json::from_slice(body).map_err(format_error)?;
    let mut releases: Vec<Release> = list
        .into_iter()
        .filter(|r| !r.draft && !r.prerelease)
        .filter_map(|r| {
            Some(Release {
                version: app.version_of_tag(&r.tag_name)?,
                date: r.published_at.as_deref().and_then(date_of),
                notes: notes::clean(r.body.as_deref().unwrap_or_default()),
            })
        })
        .collect();
    releases.sort_by(|a, b| compare(&app.feed, &b.version, &a.version));
    // A few spare, for releases that the app's channel does not offer yet.
    releases.truncate(SHOWN * 2);
    Ok(releases)
}

/// Asks GitHub for an app's releases. On an error, keep using the old [`History`].
pub async fn history(
    source: &impl Source,
    app: &CatalogApp,
    cached: Option<&History>,
) -> Result<History, FeedError> {
    let url = format!(
        "https://api.github.com/repos/{}/releases?per_page=30",
        app.repo
    );
    let etag = cached.and_then(|c| c.etag.as_deref());
    match source.api(&url, etag).await? {
        None => Ok(cached.cloned().unwrap_or_default()),
        Some(reply) => Ok(History {
            releases: parse_history(app, &reply.body)?,
            digests: parse_digests(app, &reply.body)?,
            etag: reply.etag,
        }),
    }
}

/// What the app page lists: the feed's release first, then older ones, five at most.
pub fn releases(app: &CatalogApp, latest: &FeedRelease, history: &[Release]) -> Vec<Release> {
    let same = history.iter().find(|r| r.version == latest.version);
    let mut head = Release {
        version: latest.version.clone(),
        date: latest.date.clone(),
        notes: latest.notes.clone(),
    };
    if let Some(same) = same {
        head.date = head.date.or_else(|| same.date.clone());
        if head.notes.is_empty() {
            head.notes = same.notes.clone();
        }
    }
    if head.notes.is_empty() {
        head.notes = notes::clean("");
    }
    let mut known = BTreeSet::new();
    let older = history.iter().filter(|r| {
        compare(&app.feed, &r.version, &latest.version) == Ordering::Less
            && known.insert(&r.version)
    });
    std::iter::once(head)
        .chain(older.cloned())
        .take(SHOWN)
        .collect()
}
