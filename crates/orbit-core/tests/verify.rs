//! The real signatures in `backend/samples`, and minisign with a key made here.

use std::path::PathBuf;

use base64::{engine::general_purpose::STANDARD, Engine};
use blake2::{Blake2b512, Digest};
use ed25519_dalek::{Signer, SigningKey};
use orbit_core::types::{FeedRelease, ReleaseFile};
use orbit_core::verify::{self, Proof, VerifyError};
use serde_json::Value;
use sha2::Sha256;

fn backend(name: &str) -> Vec<u8> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../backend");
    let bytes = std::fs::read(root.join(name)).unwrap();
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

fn feed(app: &str) -> Value {
    let catalog: Value = serde_json::from_slice(&backend("catalog.json")).unwrap();
    let apps = catalog["apps"].as_array().unwrap();
    apps.iter().find(|a| a["id"] == app).unwrap()["feed"].clone()
}

fn changed(data: &[u8]) -> Vec<u8> {
    let mut data = data.to_vec();
    let middle = data.len() / 2;
    data[middle] ^= 1;
    data
}

#[test]
fn vortexmc_feed_signature() {
    let data = backend("samples/vortexmc-update.json");
    let signature = String::from_utf8(backend("samples/vortexmc-update.json.sig")).unwrap();
    let key = feed("vortexmc")["ed25519"].as_str().unwrap().to_owned();
    verify::ed25519(&data, &signature, &key).unwrap();

    assert!(verify::ed25519(&changed(&data), &signature, &key).is_err());
    let other = STANDARD.encode(SigningKey::from_bytes(&[7; 32]).verifying_key());
    assert!(verify::ed25519(&data, &signature, &other).is_err());
    assert!(verify::ed25519(&data, "", &key).is_err());
    assert!(verify::ed25519(&data, &signature, "AAAA").is_err());
}

#[test]
fn grabbit_list_signature() {
    let list = backend("samples/grabbit-SHA256SUMS");
    let signature = backend("samples/grabbit-SHA256SUMS.sig");
    let feed = feed("grabbit");
    let n = feed["rsa_modulus"].as_str().unwrap();
    let e = feed["rsa_exponent"].as_u64().unwrap() as u32;
    verify::rsa_sha256(&list, &signature, n, e).unwrap();

    assert!(verify::rsa_sha256(&changed(&list), &signature, n, e).is_err());
    assert!(verify::rsa_sha256(&list, &changed(&signature), n, e).is_err());
    assert!(verify::rsa_sha256(&list, &signature[1..], n, e).is_err());
    let mut other = n.to_owned();
    other.replace_range(100..101, if &n[100..101] == "0" { "1" } else { "0" });
    assert!(verify::rsa_sha256(&list, &signature, &other, e).is_err());
    assert!(verify::rsa_sha256(&list, &signature, "abcd", e).is_err());

    let list = String::from_utf8(list).unwrap();
    assert_eq!(
        verify::sum_for(&list, "grabbit-linux-x64.tar.gz").unwrap(),
        "3010f8f75b7e7d1875344aad57bfb5d2214ccf6380c61910def30342d906424b"
    );
    assert_eq!(verify::sum_for(&list, "linux-x64.tar.gz"), None);
    assert_eq!(
        verify::sum_for(&format!("{list}{list}"), "updates.json"),
        None
    );
}

/// `(public key, signature)` in Tauri's form.
fn minisign(seed: u8, data: &[u8]) -> (String, String) {
    signed(seed, data, "timestamp:1\tfile:app")
}

fn signed(seed: u8, data: &[u8], comment: &str) -> (String, String) {
    let secret = SigningKey::from_bytes(&[seed; 32]);
    let id = [seed; 8];
    let public = [b"Ed".as_slice(), &id, secret.verifying_key().as_bytes()].concat();
    let public = format!("untrusted comment: key\n{}\n", STANDARD.encode(public));
    let signature = secret.sign(&Blake2b512::digest(data)).to_bytes();
    let global = secret.sign(&[&signature[..], comment.as_bytes()].concat());
    let text = format!(
        "untrusted comment: sig\n{}\ntrusted comment: {comment}\n{}\n",
        STANDARD.encode([b"ED".as_slice(), &id, &signature].concat()),
        STANDARD.encode(global.to_bytes()),
    );
    (STANDARD.encode(public), STANDARD.encode(text))
}

#[test]
fn files() {
    let dir = tempfile::tempdir().unwrap();
    let data: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    let good = dir.path().join("good");
    let bad = dir.path().join("bad");
    let cut = dir.path().join("cut");
    std::fs::write(&good, &data).unwrap();
    std::fs::write(&bad, changed(&data)).unwrap();
    std::fs::write(&cut, &data[..data.len() - 1]).unwrap();

    let sha = format!("{:x}", Sha256::digest(&data));
    let (key, signature) = minisign(1, &data);
    let (other_key, _) = minisign(2, &data);
    let proofs = [
        Proof::new(Some(&sha), None, None).unwrap(),
        Proof::new(Some(&sha.to_uppercase()), Some(""), None).unwrap(),
        Proof::new(None, Some(&signature), Some(&key)).unwrap(),
        Proof::new(Some(&sha), Some(&signature), Some(&key)).unwrap(),
    ];
    for proof in proofs {
        proof.check_file(&good).unwrap();
        assert!(proof.check_file(&bad).is_err());
        assert!(proof.check_file(&cut).is_err());
    }
    let wrong_key = Proof::new(None, Some(&signature), Some(&other_key)).unwrap();
    assert!(matches!(
        wrong_key.check_file(&good),
        Err(VerifyError::BadSignature)
    ));
    // A right signature does not excuse a wrong checksum
    let zeros = "0".repeat(64);
    let both = Proof::new(Some(&zeros), Some(&signature), Some(&key)).unwrap();
    assert!(matches!(
        both.check_file(&good),
        Err(VerifyError::BadSha256)
    ));

    assert!(matches!(
        Proof::new(None, Some(""), Some(&key)),
        Err(VerifyError::NoProof)
    ));
    assert!(Proof::new(Some(&sha), Some(&signature), None).is_err());
    assert!(Proof::new(Some("abc"), None, None).is_err());
}

#[test]
fn a_signature_is_bound_to_file_and_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("download");
    std::fs::write(&path, b"old installer").unwrap();
    let (key, signature) = signed(
        1,
        b"old installer",
        "timestamp:1\tfile:App_1.0.10_x64-setup.exe",
    );
    let check = |version: &str, name: &str| {
        let release = FeedRelease {
            version: version.into(),
            date: None,
            notes: Vec::new(),
            file: ReleaseFile {
                url: format!("https://github.com/o/a/releases/download/v{version}/{name}"),
                size: None,
                sha256: None,
                signature: Some(signature.clone()),
            },
        };
        Proof::for_release(&release, Some(&key))
            .unwrap()
            .check_file(&path)
    };
    check("1.0.10", "App_1.0.10_x64-setup.exe").unwrap();
    for (version, name) in [
        // Advertised as new, under its own name or a new one.
        ("2.0.0", "App_1.0.10_x64-setup.exe"),
        ("2.0.0", "App_2.0.0_x64-setup.exe"),
        // Part of a number is not the version.
        ("1.0.1", "App_1.0.10_x64-setup.exe"),
        ("0.10", "App_1.0.10_x64-setup.exe"),
    ] {
        assert!(
            matches!(check(version, name), Err(VerifyError::OtherFile)),
            "{version} {name}"
        );
    }
}

#[test]
fn the_real_signed_names_carry_the_version() {
    let mut signed = 0;
    for app in ["cueform", "vidsize"] {
        let latest: Value =
            serde_json::from_slice(&backend(&format!("samples/{app}-latest.json"))).unwrap();
        let version = latest["version"].as_str().unwrap();
        for platform in latest["platforms"].as_object().unwrap().values() {
            let signature = platform["signature"].as_str().unwrap();
            if signature.is_empty() {
                continue;
            }
            let text = String::from_utf8(STANDARD.decode(signature).unwrap()).unwrap();
            let comment = text
                .lines()
                .find_map(|l| l.strip_prefix("trusted comment: "))
                .unwrap();
            let url = platform["url"].as_str().unwrap();
            assert!(verify::names(comment, url, version), "{comment} {url}");
            signed += 1;
        }
    }
    assert_eq!(signed, 5);
}

#[test]
fn the_real_minisign_keys_and_signatures_parse() {
    for app in ["cueform", "vidsize"] {
        let key = feed(app)["minisign"].as_str().unwrap().to_owned();
        let latest: Value =
            serde_json::from_slice(&backend(&format!("samples/{app}-latest.json"))).unwrap();
        for platform in latest["platforms"].as_object().unwrap().values() {
            let proof = Proof::new(
                platform["sha256"].as_str(),
                platform["signature"].as_str(),
                Some(&key),
            )
            .unwrap();
            // The released file is not here, so anything else must be refused
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("not-it");
            std::fs::write(&path, b"not the release").unwrap();
            assert!(proof.check_file(&path).is_err());
        }
    }
}
