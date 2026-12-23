//! Turns commit lists and pull request titles into a few plain lines for people.

use std::sync::LazyLock;

use regex::Regex;

const MAX_LINES: usize = 8;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a fixed pattern")
}

static BULLET: LazyLock<Regex> = LazyLock::new(|| re(r"^([-*+•]|\d+\.)\s+"));
static INTERNAL: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)^(ci|test|chore)(\([^)]*\))?!?:"));
static PREFIX: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)^(feat|fix)(\([^)]*\))?!?:\s*"));
static AUTHOR: LazyLock<Regex> = LazyLock::new(|| re(r"(^|\s+)by @\S+.*$"));
static MD_LINK: LazyLock<Regex> = LazyLock::new(|| re(r"\[([^\]]*)\]\([^)]*\)"));
static URL: LazyLock<Regex> = LazyLock::new(|| re(r"(\s+in)?\s*\(?<?https?://[^\s)>]+>?\)?"));
static HASH_IN_BRACKETS: LazyLock<Regex> = LazyLock::new(|| re(r"\s*\([0-9a-f]{7,40}\)"));
static WORD: LazyLock<Regex> = LazyLock::new(|| re(r"\b[0-9a-f]{7,40}\b"));

/// At most eight lines; "Small fixes." when nothing is left.
pub fn clean(body: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for raw in body.lines() {
        if let Some(line) = clean_line(raw) {
            if !lines.contains(&line) {
                lines.push(line);
                if lines.len() == MAX_LINES {
                    break;
                }
            }
        }
    }
    if lines.is_empty() {
        lines.push("Small fixes.".into());
    }
    lines
}

fn clean_line(raw: &str) -> Option<String> {
    let line = raw.trim();
    if line.starts_with('#') || line.starts_with("<!--") || line.contains("Full Changelog") {
        return None;
    }
    let line = BULLET.replace(line, "");
    let line = line.trim();
    if line.starts_with("Merge ") || INTERNAL.is_match(line) {
        return None;
    }
    let line = MD_LINK.replace_all(line, "$1").replace("**", "");
    let line = line.replace('`', "");
    let line = AUTHOR.replace(&line, "");
    let line = URL.replace_all(&line, "");
    let line = HASH_IN_BRACKETS.replace_all(&line, "");
    // A bare hash has both digits and letters; a plain number or word does not.
    let line = WORD.replace_all(&line, |found: &regex::Captures| {
        let word = &found[0];
        let hash = word.bytes().any(|b| b.is_ascii_digit())
            && word.bytes().any(|b| b.is_ascii_alphabetic());
        if hash {
            String::new()
        } else {
            word.to_string()
        }
    });
    let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
    let line = PREFIX.replace(&line, "");
    let mut chars = line.chars();
    let first = chars.next()?;
    let line: String = first.to_uppercase().chain(chars).collect();
    line.chars().any(char::is_alphabetic).then_some(line)
}
