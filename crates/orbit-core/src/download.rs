//! Resumable downloads with a free space check, verified before anything is installed.
//!
//! Every request, and every redirect, is checked against a [`Policy`]. A cancelled or
//! cut download stays as `<name>.part` and is resumed with `Range` and `If-Range`; a
//! file that fails its [`Proof`] is deleted. To cancel, drop the future.

use std::collections::BTreeSet;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use reqwest::{header, Client, Response, StatusCode, Url};
use tokio::io::AsyncWriteExt;

use crate::verify::{Proof, VerifyError};

/// "Files above 600 MB" are refused.
pub const MAX_SIZE: u64 = 600_000_000;
const MAX_REDIRECTS: usize = 5;
/// A part that was not touched for this long is not going to be resumed.
const STALE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const GITHUB_FILE_HOSTS: [&str; 3] = [
    "https://objects.githubusercontent.com/",
    "https://release-assets.githubusercontent.com/",
    "https://github-releases.githubusercontent.com/",
];

#[derive(Debug, thiserror::Error)]
pub enum DownloadError {
    #[error("refused an address outside the app's own releases")]
    Refused,
    #[error("too many redirects")]
    Redirects,
    #[error("the server answered {0}")]
    Status(u16),
    #[error("the connection failed: {0}")]
    Network(#[from] reqwest::Error),
    #[error("the download stopped early")]
    Cut,
    #[error("the file is larger than allowed")]
    TooLarge,
    #[error("the server's size does not match the expected size")]
    Size,
    #[error("not enough free space: {needed} bytes needed, {available} free")]
    Space { needed: u64, available: u64 },
    #[error("unusable file name")]
    Name,
    #[error(transparent)]
    Verify(#[from] VerifyError),
    #[error("cannot write the download: {0}")]
    Io(#[from] io::Error),
}

/// Which addresses may be asked. A rule is a URL ending in `/`; an address matches
/// when scheme, host and port are equal and its path starts with the rule's path.
#[derive(Debug, Clone)]
pub struct Policy {
    start: Vec<Url>,
    redirect_only: Vec<Url>,
}

impl Policy {
    /// The releases of one `owner/name` repository, plus redirects to GitHub's file hosts.
    pub fn github(repo: &str) -> Result<Self, DownloadError> {
        Self::check_repo(repo)?;
        Self::custom(
            &[&format!("https://github.com/{repo}/releases/")],
            &GITHUB_FILE_HOSTS,
        )
    }

    /// The `feed` branch of one `owner/name` repository, without redirects. For
    /// reading that feed only: files to install come from [`Policy::github`].
    pub fn feed_branch(repo: &str) -> Result<Self, DownloadError> {
        Self::check_repo(repo)?;
        Self::custom(
            &[&format!(
                "https://raw.githubusercontent.com/{repo}/refs/heads/feed/"
            )],
            &[],
        )
    }

    fn check_repo(repo: &str) -> Result<(), DownloadError> {
        let plain = |part: &str| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        };
        match repo.split_once('/') {
            Some((owner, name)) if plain(owner) && plain(name) => Ok(()),
            _ => Err(DownloadError::Refused),
        }
    }

    /// Other rules, for the tests' local server. The app uses [`Policy::github`].
    pub fn custom(start: &[&str], redirect_only: &[&str]) -> Result<Self, DownloadError> {
        let parse = |rules: &[&str]| {
            rules
                .iter()
                .map(|r| match Url::parse(r) {
                    Ok(url) if url.path().ends_with('/') => Ok(url),
                    _ => Err(DownloadError::Refused),
                })
                .collect::<Result<Vec<_>, _>>()
        };
        Ok(Self {
            start: parse(start)?,
            redirect_only: parse(redirect_only)?,
        })
    }

    fn allows(&self, url: &Url, redirected: bool) -> bool {
        // GitHub names ignore case. Encoded slashes could step out of the path.
        let path = url.path().to_ascii_lowercase();
        if !url.username().is_empty()
            || url.password().is_some()
            || path.contains("%2f")
            || path.contains("%5c")
        {
            return false;
        }
        let extra: &[Url] = if redirected { &self.redirect_only } else { &[] };
        self.start.iter().chain(extra).any(|rule| {
            url.scheme() == rule.scheme()
                && url.host_str() == rule.host_str()
                && url.port_or_known_default() == rule.port_or_known_default()
                && path.starts_with(&rule.path().to_ascii_lowercase())
        })
    }
}

/// One file to download.
#[derive(Debug, Clone, Copy)]
pub struct Job<'a> {
    pub url: &'a str,
    /// The sha256, or the version when the feed gives none.
    pub name: &'a str,
    /// When the feed gives it; the server has to agree.
    pub size: Option<u64>,
    pub proof: &'a Proof,
    pub policy: &'a Policy,
}

pub struct Downloader {
    client: Client,
    dir: PathBuf,
    one_at_a_time: tokio::sync::Mutex<()>,
    free_space: fn(&Path) -> io::Result<u64>,
}

impl Downloader {
    /// `dir` is `<data>/downloads`.
    pub fn new(dir: impl Into<PathBuf>) -> Result<Self, DownloadError> {
        let client = Client::builder()
            .user_agent("Orbit")
            // Each hop is checked in `get`
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(30))
            .read_timeout(Duration::from_secs(60))
            .build()?;
        Ok(Self {
            client,
            dir: dir.into(),
            one_at_a_time: Default::default(),
            free_space: |dir| fs4::available_space(dir),
        })
    }

    /// Replaces how free space is measured (Android may need its own, tests do).
    pub fn with_free_space(mut self, free_space: fn(&Path) -> io::Result<u64>) -> Self {
        self.free_space = free_space;
        self
    }

    /// A small file such as a feed or its signature, at most `max` bytes.
    pub async fn get_small(
        &self,
        url: &str,
        policy: &Policy,
        max: usize,
    ) -> Result<Vec<u8>, DownloadError> {
        let mut response = self.get(url, policy, None).await?;
        ok(&response)?;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            if chunk.len() > max - body.len() {
                return Err(DownloadError::TooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(body)
    }

    /// `Content-Length` from a GET that is closed before the body.
    pub async fn remote_size(&self, url: &str, policy: &Policy) -> Result<u64, DownloadError> {
        let response = self.get(url, policy, None).await?;
        ok(&response)?;
        let size = response.content_length().ok_or(DownloadError::Size)?;
        if size > MAX_SIZE {
            return Err(DownloadError::TooLarge);
        }
        Ok(size)
    }

    /// The file of an earlier [`Downloader::fetch`] of this job, if it is still
    /// here and still passes its proof. Nothing is asked of the network.
    pub async fn cached(&self, job: Job<'_>) -> Option<PathBuf> {
        let done = self.dir.join(done_name(&job).ok()?);
        check(job.proof, &done).await.ok()?.ok()?;
        Some(done)
    }

    /// The name in the download folder that [`Downloader::fetch`] gives this job.
    pub fn file_name(job: &Job<'_>) -> Result<String, DownloadError> {
        done_name(job)
    }

    /// Deletes every file that is not in `keep`, except parts that may still be
    /// resumed. Does nothing while a download is running.
    pub async fn sweep(&self, keep: &BTreeSet<String>) {
        let Ok(_turn) = self.one_at_a_time.try_lock() else {
            return;
        };
        let Ok(mut entries) = tokio::fs::read_dir(&self.dir).await else {
            return;
        };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            if keep.contains(&name) {
                continue;
            }
            if name.ends_with(".part") || name.ends_with(".part.from") {
                let age = entry.metadata().await.ok().and_then(|m| m.modified().ok());
                let age = age.and_then(|at| SystemTime::now().duration_since(at).ok());
                if age.is_none_or(|age| age < STALE) {
                    continue;
                }
            }
            let _ = tokio::fs::remove_file(entry.path()).await;
        }
    }

    /// Downloads, or resumes, and verifies. The returned file has passed its proof and
    /// keeps the URL's file name as its ending; the caller deletes it after installing.
    /// A file that is already here and passes is returned without any request.
    /// `progress(done, total)` is called for every piece received.
    pub async fn fetch(
        &self,
        job: Job<'_>,
        mut progress: impl FnMut(u64, u64),
    ) -> Result<PathBuf, DownloadError> {
        let _turn = self.one_at_a_time.lock().await;
        if job.size.is_some_and(|s| s > MAX_SIZE) {
            return Err(DownloadError::TooLarge);
        }
        let url = Url::parse(job.url).map_err(|_| DownloadError::Refused)?;
        if !job.policy.allows(&url, false) {
            return Err(DownloadError::Refused);
        }
        let done = done_name(&job)?;

        tokio::fs::create_dir_all(&self.dir).await?;
        let part = self.dir.join(format!("{done}.part"));
        let note = self.dir.join(format!("{done}.part.from"));
        let done = self.dir.join(done);
        if len(&done).await.is_some() {
            if check(job.proof, &done).await?.is_ok() {
                return Ok(done);
            }
            tokio::fs::remove_file(&done).await?;
        }

        let complete = job.size.is_some() && job.size == len(&part).await;
        if !complete {
            self.receive(&job, &part, &note, &mut progress).await?;
        }

        if let Err(error) = check(job.proof, &part).await? {
            discard(&part, &note).await;
            return Err(error.into());
        }
        tokio::fs::rename(&part, &done).await?;
        let _ = tokio::fs::remove_file(&note).await;
        Ok(done)
    }

    /// Fills `part` with the whole file.
    async fn receive(
        &self,
        job: &Job<'_>,
        part: &Path,
        note: &Path,
        progress: &mut impl FnMut(u64, u64),
    ) -> Result<(), DownloadError> {
        // The note holds the address and the validator the part was started with.
        let resume = match (len(part).await, tokio::fs::read_to_string(note).await) {
            (Some(have), Ok(text)) if have > 0 && job.size.is_none_or(|s| have < s) => text
                .split_once('\n')
                .filter(|(from, validator)| *from == job.url && !validator.is_empty())
                .map(|(_, validator)| (have, validator.to_owned())),
            _ => None,
        };

        let range = resume.as_ref().map(|(have, v)| (*have, v.as_str()));
        let mut response = self.get(job.url, job.policy, range).await?;
        let mut have = 0;
        let total = match (response.status(), &resume) {
            (StatusCode::PARTIAL_CONTENT, Some((from, _))) => {
                have = *from;
                match content_range(&response) {
                    Some((start, end, total))
                        if start == have && end.checked_add(1) == Some(total) =>
                    {
                        total
                    }
                    _ => {
                        discard(part, note).await;
                        return Err(DownloadError::Size);
                    }
                }
            }
            // The part cannot be continued: start over
            (StatusCode::RANGE_NOT_SATISFIABLE, Some(_)) => {
                discard(part, note).await;
                response = self.get(job.url, job.policy, None).await?;
                ok(&response)?;
                response
                    .content_length()
                    .or(job.size)
                    .ok_or(DownloadError::Size)?
            }
            _ => {
                ok(&response)?;
                response
                    .content_length()
                    .or(job.size)
                    .ok_or(DownloadError::Size)?
            }
        };
        let wrong = if total > MAX_SIZE {
            Some(DownloadError::TooLarge)
        } else if job.size.is_some_and(|s| s != total) {
            Some(DownloadError::Size)
        } else {
            None
        };
        if let Some(error) = wrong {
            discard(part, note).await;
            return Err(error);
        }

        // "Twice the size", less what is already on disk
        let needed = total * 2 - have.min(total);
        let available = (self.free_space)(&self.dir)?;
        if available < needed {
            return Err(DownloadError::Space { needed, available });
        }

        let mut file = if have > 0 {
            tokio::fs::OpenOptions::new()
                .append(true)
                .open(part)
                .await?
        } else {
            discard(part, note).await;
            tokio::fs::write(note, format!("{}\n{}", job.url, validator(&response))).await?;
            tokio::fs::File::create(part).await?
        };

        progress(have, total);
        let failure = loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    if chunk.len() as u64 > total - have {
                        drop(file);
                        discard(part, note).await;
                        return Err(DownloadError::TooLarge);
                    }
                    file.write_all(&chunk).await?;
                    have += chunk.len() as u64;
                    progress(have, total);
                }
                Ok(None) => break None,
                Err(error) => break Some(error),
            }
        };
        // Keep what arrived, also after a failure, so that it can be resumed
        file.flush().await?;
        file.sync_all().await?;
        match failure {
            _ if have == total => Ok(()),
            Some(error) if !error.is_body() && !error.is_decode() => Err(error.into()),
            _ => Err(DownloadError::Cut),
        }
    }

    /// A GET that follows redirects itself, checking every address first.
    async fn get(
        &self,
        url: &str,
        policy: &Policy,
        resume: Option<(u64, &str)>,
    ) -> Result<Response, DownloadError> {
        let mut url = Url::parse(url).map_err(|_| DownloadError::Refused)?;
        for hop in 0..=MAX_REDIRECTS {
            if !policy.allows(&url, hop > 0) {
                return Err(DownloadError::Refused);
            }
            let mut request = self
                .client
                .get(url.clone())
                .header(header::ACCEPT_ENCODING, "identity");
            if let Some((from, validator)) = resume {
                request = request
                    .header(header::RANGE, format!("bytes={from}-"))
                    .header(header::IF_RANGE, validator);
            }
            let response = request.send().await?;
            if !matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
                return Ok(response);
            }
            url = response
                .headers()
                .get(header::LOCATION)
                .and_then(|l| l.to_str().ok())
                .and_then(|l| url.join(l).ok())
                .ok_or(DownloadError::Refused)?;
        }
        Err(DownloadError::Redirects)
    }
}

fn ok(response: &Response) -> Result<(), DownloadError> {
    match response.status() {
        StatusCode::OK => Ok(()),
        status => Err(DownloadError::Status(status.as_u16())),
    }
}

/// `bytes 5-9/10`
fn content_range(response: &Response) -> Option<(u64, u64, u64)> {
    let value = response
        .headers()
        .get(header::CONTENT_RANGE)?
        .to_str()
        .ok()?;
    let (range, total) = value.strip_prefix("bytes ")?.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    Some((start.parse().ok()?, end.parse().ok()?, total.parse().ok()?))
}

/// What `If-Range` may carry: a strong ETag, or else the date. Empty if neither.
fn validator(response: &Response) -> &str {
    let text = |name| response.headers().get(name).and_then(|v| v.to_str().ok());
    text(header::ETAG)
        .filter(|tag| !tag.starts_with("W/"))
        .or_else(|| text(header::LAST_MODIFIED))
        .unwrap_or_default()
}

fn safe_name(name: &str) -> Result<&str, DownloadError> {
    let fine = !name.is_empty()
        && name.len() <= 100
        && !name.starts_with('.')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.+".contains(&b));
    fine.then_some(name).ok_or(DownloadError::Name)
}

/// `<name>-<the URL's file name>`.
fn done_name(job: &Job<'_>) -> Result<String, DownloadError> {
    let url = Url::parse(job.url).map_err(|_| DownloadError::Refused)?;
    let file_name = url.path_segments().and_then(|mut s| s.next_back());
    let file_name = safe_name(file_name.unwrap_or_default())?;
    Ok(format!("{}-{file_name}", safe_name(job.name)?))
}

/// Hashing runs off the async threads.
async fn check(proof: &Proof, file: &Path) -> io::Result<Result<(), VerifyError>> {
    let (proof, file) = (proof.clone(), file.to_path_buf());
    tokio::task::spawn_blocking(move || proof.check_file(&file))
        .await
        .map_err(io::Error::other)
}

async fn len(path: &Path) -> Option<u64> {
    tokio::fs::metadata(path).await.ok().map(|m| m.len())
}

async fn discard(part: &Path, note: &Path) {
    let _ = tokio::fs::remove_file(part).await;
    let _ = tokio::fs::remove_file(note).await;
}
