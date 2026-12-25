//! Downloads against a server on this computer. Nothing here reaches a real site.

use std::path::Path;
use std::sync::{Arc, Mutex};

use orbit_core::download::{DownloadError, Downloader, Job, Policy, MAX_SIZE};
use orbit_core::verify::{Proof, VerifyError};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// Gets the request (head, lower case) and returns the raw answer; the connection
/// then closes, so a short body is a cut download.
type Handler = dyn Fn(&str) -> Vec<u8> + Send + Sync;

struct Server {
    base: String,
    requests: Arc<Mutex<Vec<String>>>,
}

async fn serve(handler: impl Fn(&str) -> Vec<u8> + Send + Sync + 'static) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let (log, handler): (_, Arc<Handler>) = (requests.clone(), Arc::new(handler));
    tokio::spawn(async move {
        loop {
            let (mut socket, _) = listener.accept().await.unwrap();
            let (log, handler) = (log.clone(), handler.clone());
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut buffer = [0; 1024];
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    match socket.read(&mut buffer).await {
                        Ok(n) if n > 0 => head.extend_from_slice(&buffer[..n]),
                        _ => return,
                    }
                }
                let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                log.lock().unwrap().push(head.clone());
                let _ = socket.write_all(&handler(&head)).await;
                let _ = socket.shutdown().await;
            });
        }
    });
    Server { base, requests }
}

fn answer(status: &str, headers: &str, length: usize, body: &[u8]) -> Vec<u8> {
    let head = format!(
        "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {length}\r\n{headers}\r\n"
    );
    [head.as_bytes(), body].concat()
}

fn whole(body: &[u8]) -> Vec<u8> {
    answer("200 OK", "ETag: \"v1\"\r\n", body.len(), body)
}

fn redirect(to: &str) -> Vec<u8> {
    answer("302 Found", &format!("Location: {to}\r\n"), 0, b"")
}

fn data() -> Vec<u8> {
    (0..300_000u32).map(|i| (i % 251) as u8).collect()
}

fn proof(data: &[u8]) -> Proof {
    Proof::new(Some(&format!("{:x}", Sha256::digest(data))), None, None).unwrap()
}

fn policy(server: &Server) -> Policy {
    Policy::custom(
        &[&format!("{}/me/app/releases/", server.base)],
        &[&format!("{}/files/", server.base)],
    )
    .unwrap()
}

async fn fetch(
    server: &Server,
    dir: &Path,
    size: Option<u64>,
    proof: &Proof,
) -> Result<std::path::PathBuf, DownloadError> {
    let url = format!("{}/me/app/releases/App.bin", server.base);
    let policy = policy(server);
    let job = Job {
        url: &url,
        name: "1.0.0",
        size,
        proof,
        policy: &policy,
    };
    Downloader::new(dir).unwrap().fetch(job, |_, _| {}).await
}

fn empty(dir: &Path) -> bool {
    std::fs::read_dir(dir).map_or(true, |mut d| d.next().is_none())
}

#[tokio::test]
async fn a_good_file_passes_through_an_allowed_redirect() {
    let server = serve(|head| {
        if head.starts_with("get /me/") {
            redirect("/files/abc?token=1")
        } else {
            whole(&data())
        }
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let url = format!("{}/me/app/releases/App.bin", server.base);
    let (policy, proof) = (policy(&server), proof(&data()));
    let job = Job {
        url: &url,
        name: "1.0.0",
        size: None,
        proof: &proof,
        policy: &policy,
    };
    let mut last = (0, 0);
    let downloader = Downloader::new(dir.path()).unwrap();
    let path = downloader
        .fetch(job, |done, total| last = (done, total))
        .await
        .unwrap();
    assert_eq!(path, dir.path().join("1.0.0-App.bin"));
    assert_eq!(std::fs::read(&path).unwrap(), data());
    assert_eq!(last, (300_000, 300_000));
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);

    assert_eq!(
        downloader.remote_size(&url, &policy).await.unwrap(),
        300_000
    );
    assert_eq!(
        downloader
            .get_small(&url, &policy, 300_000)
            .await
            .unwrap()
            .len(),
        300_000
    );
    assert!(matches!(
        downloader.get_small(&url, &policy, 100).await,
        Err(DownloadError::TooLarge)
    ));
}

#[tokio::test]
async fn a_changed_byte_is_refused_and_deleted() {
    let server = serve(|_| {
        let mut bad = data();
        bad[1234] ^= 1;
        whole(&bad)
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let result = fetch(&server, dir.path(), Some(300_000), &proof(&data())).await;
    assert!(matches!(
        result,
        Err(DownloadError::Verify(VerifyError::BadSha256))
    ));
    assert!(empty(dir.path()));
}

/// Cuts the first answer at 100 000 bytes, then serves ranges of `later`.
async fn cutting(later: Vec<u8>, tag: &'static str) -> Server {
    let count = Mutex::new(0);
    serve(move |head| {
        let mut count = count.lock().unwrap();
        *count += 1;
        if *count == 1 {
            return answer("200 OK", "ETag: \"v1\"\r\n", 300_000, &data()[..100_000]);
        }
        let from = head
            .split("range: bytes=")
            .nth(1)
            .and_then(|r| r.split('-').next()?.parse::<usize>().ok());
        match from {
            Some(from) if head.contains(&format!("if-range: {tag}\r\n")) => {
                let range = format!("Content-Range: bytes {from}-299999/300000\r\n");
                answer(
                    "206 Partial Content",
                    &range,
                    300_000 - from,
                    &later[from..],
                )
            }
            _ => whole(&later),
        }
    })
    .await
}

#[tokio::test]
async fn a_cut_download_fails_and_then_resumes() {
    let server = cutting(data(), "\"v1\"").await;
    let dir = tempfile::tempdir().unwrap();
    let proof = proof(&data());

    let first = fetch(&server, dir.path(), None, &proof).await;
    assert!(matches!(first, Err(DownloadError::Cut)), "{first:?}");
    let part = dir.path().join("1.0.0-App.bin.part");
    assert_eq!(std::fs::metadata(&part).unwrap().len(), 100_000);
    assert!(!dir.path().join("1.0.0-App.bin").exists());

    let path = fetch(&server, dir.path(), None, &proof).await.unwrap();
    assert_eq!(std::fs::read(path).unwrap(), data());
    let requests = server.requests.lock().unwrap();
    assert!(requests[1].contains("range: bytes=100000-\r\n"));
    assert!(requests[1].contains("if-range: \"v1\"\r\n"));
}

#[tokio::test]
async fn a_file_that_changed_on_the_server_starts_over() {
    // The server's ETag is now "v2", so If-Range gets the whole new file
    let new: Vec<u8> = data().iter().map(|b| b.wrapping_add(1)).collect();
    let server = cutting(new.clone(), "\"v2\"").await;
    let dir = tempfile::tempdir().unwrap();
    let proof = proof(&new);
    assert!(fetch(&server, dir.path(), None, &proof).await.is_err());
    let path = fetch(&server, dir.path(), None, &proof).await.unwrap();
    assert_eq!(std::fs::read(path).unwrap(), new);
}

#[tokio::test]
async fn a_part_from_another_address_is_not_continued() {
    let server = serve(|_| whole(&data())).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("1.0.0-App.bin.part"), b"other").unwrap();
    std::fs::write(
        dir.path().join("1.0.0-App.bin.part.from"),
        "http://else/x\n\"v1\"",
    )
    .unwrap();
    fetch(&server, dir.path(), None, &proof(&data()))
        .await
        .unwrap();
    assert!(!server.requests.lock().unwrap()[0].contains("range:"));
}

#[tokio::test]
async fn redirects_elsewhere_are_refused_without_asking() {
    let other = serve(|_| whole(&data())).await;
    let elsewhere = format!("{}/files/x", other.base);
    for to in [
        elsewhere.as_str(),
        "/you/app/releases/App.bin",
        "/me/app/releases/../../secret",
        "/me/app/releases/..%2F..%2Fsecret",
    ] {
        let to = to.to_owned();
        let server = serve(move |_| redirect(&to)).await;
        let dir = tempfile::tempdir().unwrap();
        let result = fetch(&server, dir.path(), None, &proof(&data())).await;
        assert!(matches!(result, Err(DownloadError::Refused)), "{result:?}");
        assert_eq!(server.requests.lock().unwrap().len(), 1);
        assert!(empty(dir.path()));
    }
    assert!(other.requests.lock().unwrap().is_empty());

    let server = serve(|_| redirect("/files/again")).await;
    let dir = tempfile::tempdir().unwrap();
    let result = fetch(&server, dir.path(), None, &proof(&data())).await;
    assert!(matches!(result, Err(DownloadError::Redirects)));
}

#[tokio::test]
async fn the_github_policy_refuses_other_addresses() {
    let policy = Policy::github("PABLO-EXT0/cueform").unwrap();
    let downloader = Downloader::new("unused").unwrap();
    for url in [
        "http://github.com/PABLO-EXT0/cueform/releases/download/v1/a",
        "https://github.com/PABLO-EXT0/other/releases/download/v1/a",
        "https://github.com.example/PABLO-EXT0/cueform/releases/a",
        "https://user@github.com/PABLO-EXT0/cueform/releases/a",
        "https://github.com:444/PABLO-EXT0/cueform/releases/a",
        // File hosts are for redirects only
        "https://objects.githubusercontent.com/a",
    ] {
        let result = downloader.remote_size(url, &policy).await;
        assert!(matches!(result, Err(DownloadError::Refused)), "{url}");
    }
    assert!(Policy::github("..").is_err());
    assert!(Policy::github("a/b/c").is_err());
}

#[tokio::test]
async fn oversize_files_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let proof = proof(&data());

    // Said by the feed: no request at all
    let server = serve(|_| whole(&data())).await;
    let result = fetch(&server, dir.path(), Some(MAX_SIZE + 1), &proof).await;
    assert!(matches!(result, Err(DownloadError::TooLarge)));
    assert!(server.requests.lock().unwrap().is_empty());

    // Said by the server
    let server = serve(|_| answer("200 OK", "", MAX_SIZE as usize + 1, b"x")).await;
    let result = fetch(&server, dir.path(), None, &proof).await;
    assert!(matches!(result, Err(DownloadError::TooLarge)));

    // More than the feed said
    let server = serve(|_| whole(&data())).await;
    let result = fetch(&server, dir.path(), Some(1000), &proof).await;
    assert!(matches!(result, Err(DownloadError::Size)));

    // Chunked, with no length in advance, running past the expected size
    let server = serve(|_| {
        b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n\
          8\r\n12345678\r\n0\r\n\r\n"
            .to_vec()
    })
    .await;
    let result = fetch(&server, dir.path(), Some(4), &proof).await;
    assert!(matches!(result, Err(DownloadError::TooLarge)), "{result:?}");
    assert!(empty(dir.path()));
}

#[tokio::test]
async fn too_little_space_stops_before_writing() {
    let server = serve(|_| whole(&data())).await;
    let dir = tempfile::tempdir().unwrap();
    let url = format!("{}/me/app/releases/App.bin", server.base);
    let (policy, proof) = (policy(&server), proof(&data()));
    let job = Job {
        url: &url,
        name: "1.0.0",
        size: None,
        proof: &proof,
        policy: &policy,
    };
    let downloader = Downloader::new(dir.path())
        .unwrap()
        .with_free_space(|_| Ok(599_999));
    let result = downloader.fetch(job, |_, _| {}).await;
    assert!(matches!(
        result,
        Err(DownloadError::Space {
            needed: 600_000,
            ..
        })
    ));
    assert!(empty(dir.path()));
}

#[tokio::test]
async fn a_finished_download_is_not_asked_for_again() {
    let server = serve(|_| whole(&data())).await;
    let dir = tempfile::tempdir().unwrap();
    let good = proof(&data());
    let first = fetch(&server, dir.path(), None, &good).await.unwrap();
    // As after closing and opening Orbit: a new downloader, the same folder.
    let second = fetch(&server, dir.path(), None, &good).await.unwrap();
    assert_eq!(first, second);
    assert_eq!(server.requests.lock().unwrap().len(), 1);

    // A file that no longer passes is downloaded again.
    std::fs::write(&first, b"damaged").unwrap();
    fetch(&server, dir.path(), None, &good).await.unwrap();
    assert_eq!(std::fs::read(&first).unwrap(), data());
    assert_eq!(server.requests.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn sweeping_keeps_what_is_waiting_and_what_can_resume() {
    let dir = tempfile::tempdir().unwrap();
    for name in [
        "keep.apk",
        "old.apk",
        "new.part",
        "new.part.from",
        "old.part",
    ] {
        std::fs::write(dir.path().join(name), b"x").unwrap();
    }
    let month = std::time::Duration::from_secs(30 * 24 * 60 * 60);
    std::fs::File::options()
        .write(true)
        .open(dir.path().join("old.part"))
        .unwrap()
        .set_modified(std::time::SystemTime::now() - month)
        .unwrap();
    let downloader = Downloader::new(dir.path()).unwrap();
    downloader.sweep(&["keep.apk".to_string()].into()).await;
    let mut left: Vec<String> = std::fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    left.sort();
    assert_eq!(left, ["keep.apk", "new.part", "new.part.from"]);
}
