//! Proof that a file is genuine: sha256, Ed25519, minisign and RSA.
//!
//! Feed signatures ([`ed25519`], [`rsa_sha256`]) are checked over the bytes of the feed
//! or checksum list. A downloaded file is checked against a [`Proof`], which always
//! holds at least one of sha256 and a minisign signature.

use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};

use crate::types::{FeedRelease, ReleaseFile};

#[derive(Debug, thiserror::Error)]
pub enum VerifyError {
    #[error("there is no proof that the file is genuine")]
    NoProof,
    #[error("the public key cannot be read")]
    BadKey,
    #[error("the signature is wrong or cannot be read")]
    BadSignature,
    #[error("the checksum is wrong or cannot be read")]
    BadSha256,
    #[error("the signature is for another file or version")]
    OtherFile,
    #[error("cannot read the file: {0}")]
    Io(#[from] io::Error),
}

/// VortexMC: a detached Ed25519 signature over the feed. Signature and key are base64.
pub fn ed25519(data: &[u8], signature: &str, key: &str) -> Result<(), VerifyError> {
    let key: [u8; 32] = STANDARD
        .decode(key.trim())
        .ok()
        .and_then(|k| k.try_into().ok())
        .ok_or(VerifyError::BadKey)?;
    let key = ed25519_dalek::VerifyingKey::from_bytes(&key).map_err(|_| VerifyError::BadKey)?;
    let signature = STANDARD
        .decode(signature.trim())
        .ok()
        .and_then(|s| ed25519_dalek::Signature::from_slice(&s).ok())
        .ok_or(VerifyError::BadSignature)?;
    key.verify_strict(data, &signature)
        .map_err(|_| VerifyError::BadSignature)
}

/// Orbit's own `catalog.json`: a pre-hashed minisign signature over the whole file.
/// Signature and key are as Tauri writes them.
pub fn minisign(data: &[u8], signature: &str, key: &str) -> Result<(), VerifyError> {
    let key = minisign_text(key)
        .and_then(|t| minisign_verify::PublicKey::decode(&t).ok())
        .ok_or(VerifyError::BadKey)?;
    let signature = minisign_text(signature)
        .and_then(|t| minisign_verify::Signature::decode(&t).ok())
        .ok_or(VerifyError::BadSignature)?;
    key.verify(data, &signature, false)
        .map_err(|_| VerifyError::BadSignature)
}

/// Grabbit: a raw RSA PKCS#1 v1.5 SHA-256 signature over `SHA256SUMS`.
/// The modulus is hex, as in the catalog.
pub fn rsa_sha256(
    data: &[u8],
    signature: &[u8],
    modulus_hex: &str,
    exponent: u32,
) -> Result<(), VerifyError> {
    use rsa::{pkcs1v15, signature::Verifier, traits::PublicKeyParts, BigUint, RsaPublicKey};

    let n = BigUint::parse_bytes(modulus_hex.as_bytes(), 16).ok_or(VerifyError::BadKey)?;
    let key = RsaPublicKey::new(n, BigUint::from(exponent)).map_err(|_| VerifyError::BadKey)?;
    if key.size() < 256 {
        return Err(VerifyError::BadKey); // under 2048 bits
    }
    let signature =
        pkcs1v15::Signature::try_from(signature).map_err(|_| VerifyError::BadSignature)?;
    pkcs1v15::VerifyingKey::<Sha256>::new(key)
        .verify(data, &signature)
        .map_err(|_| VerifyError::BadSignature)
}

/// Whether a minisign trusted comment is about the file at `url` and about `version`:
/// its `file:` is the URL's file name, and that name has the version between `_` or `-`.
/// The comment means nothing until the signature it belongs to is verified.
pub fn names(comment: &str, url: &str, version: &str) -> bool {
    let name = url.rsplit('/').next().unwrap_or_default();
    let apart = |c: Option<char>| matches!(c, Some('_' | '-'));
    comment
        .split('\t')
        .find_map(|field| field.strip_prefix("file:"))
        .is_some_and(|file| {
            file == name
                && file.match_indices(version).any(|(at, _)| {
                    apart(file[..at].chars().next_back())
                        && apart(file[at + version.len()..].chars().next())
                })
        })
}

/// The sha256 that a `SHA256SUMS` list gives for exactly this file name.
/// Call [`rsa_sha256`] on the list first. A name listed twice gives `None`.
pub fn sum_for(list: &str, name: &str) -> Option<String> {
    let mut found = list.lines().filter_map(|line| {
        let (sum, file) = line.split_once(' ')?;
        // "  name" is text mode, " *name" binary mode
        let file = file.strip_prefix([' ', '*'])?;
        (file == name).then_some(sum)
    });
    let sum = found.next()?;
    if found.next().is_some() {
        return None;
    }
    parse_sha256(sum).map(|_| sum.to_ascii_lowercase())
}

fn parse_sha256(hex: &str) -> Option<[u8; 32]> {
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut out = [0; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(out)
}

/// What a downloaded file must satisfy. All that is present has to pass.
/// It can only be built with at least one of the two.
#[derive(Debug, Clone)]
pub struct Proof {
    sha256: Option<[u8; 32]>,
    minisign: Option<(minisign_verify::PublicKey, String)>,
    /// URL and version that the signed file name has to carry.
    release: Option<(String, String)>,
}

impl Proof {
    /// `signature` and `minisign_key` are as Tauri writes them: base64 of the whole
    /// minisign file. An empty string counts as no value. A signature without a key
    /// is refused, not skipped.
    pub fn new(
        sha256: Option<&str>,
        signature: Option<&str>,
        minisign_key: Option<&str>,
    ) -> Result<Self, VerifyError> {
        let present = |s: &&str| !s.is_empty();
        let sha256 = sha256
            .filter(present)
            .map(|s| parse_sha256(s).ok_or(VerifyError::BadSha256))
            .transpose()?;
        let minisign = match signature.filter(present) {
            None => None,
            Some(signature) => {
                let key = minisign_key.filter(present).ok_or(VerifyError::BadKey)?;
                let key = minisign_text(key)
                    .and_then(|t| minisign_verify::PublicKey::decode(&t).ok())
                    .ok_or(VerifyError::BadKey)?;
                let text = minisign_text(signature).ok_or(VerifyError::BadSignature)?;
                minisign_verify::Signature::decode(&text).map_err(|_| VerifyError::BadSignature)?;
                Some((key, text))
            }
        };
        if sha256.is_none() && minisign.is_none() {
            return Err(VerifyError::NoProof);
        }
        Ok(Self {
            sha256,
            minisign,
            release: None,
        })
    }

    /// The proof for one file of a feed; the key is the catalog's `minisign`, if any.
    pub fn of(file: &ReleaseFile, minisign_key: Option<&str>) -> Result<Self, VerifyError> {
        Self::new(
            file.sha256.as_deref(),
            file.signature.as_deref(),
            minisign_key,
        )
    }

    /// [`Proof::of`] a release. A minisign signature does not cover the feed, so what
    /// it signed must also [name](names) this URL and version: otherwise an old signed
    /// installer could be offered as a new one.
    pub fn for_release(
        release: &FeedRelease,
        minisign_key: Option<&str>,
    ) -> Result<Self, VerifyError> {
        let mut proof = Self::of(&release.file, minisign_key)?;
        proof.release = Some((release.file.url.clone(), release.version.clone()));
        Ok(proof)
    }

    /// Reads the file once, in pieces. Blocking.
    pub fn check_file(&self, path: &Path) -> Result<(), VerifyError> {
        let signature = self
            .minisign
            .as_ref()
            .map(|(key, text)| {
                minisign_verify::Signature::decode(text)
                    .map(|s| (key, s))
                    .map_err(|_| VerifyError::BadSignature)
            })
            .transpose()?;
        // Only pre-hashed signatures can be streamed; the legacy kind is refused here.
        let mut stream = signature
            .as_ref()
            .map(|(key, s)| key.verify_stream(s))
            .transpose()
            .map_err(|_| VerifyError::BadSignature)?;

        let mut file = File::open(path)?;
        let mut sha = Sha256::new();
        let mut buffer = vec![0; 1 << 16];
        loop {
            let n = match file.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(e.into()),
            };
            sha.update(&buffer[..n]);
            if let Some(stream) = stream.as_mut() {
                stream.update(&buffer[..n]);
            }
        }
        if self.sha256.is_some_and(|want| sha.finalize()[..] != want) {
            return Err(VerifyError::BadSha256);
        }
        if let Some(mut stream) = stream {
            stream.finalize().map_err(|_| VerifyError::BadSignature)?;
        }
        // Only now is the trusted comment known to be the signer's.
        if let (Some((_, signed)), Some((url, version))) = (&signature, &self.release) {
            if !names(signed.trusted_comment(), url, version) {
                return Err(VerifyError::OtherFile);
            }
        }
        Ok(())
    }
}

fn minisign_text(base64: &str) -> Option<String> {
    String::from_utf8(STANDARD.decode(base64.trim()).ok()?).ok()
}
