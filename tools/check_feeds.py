#!/usr/bin/env python3
"""Reads backend/catalog.json, fetches every app's live feed and checks it the way Orbit must.

    python3 tools/check_feeds.py                    feeds and signatures only (a few KB)
    python3 tools/check_feeds.py --files DIR        also download every file and check it (over 800 MB)
    python3 tools/check_feeds.py --file APP PLATFORM PATH    check a file you already have

Needs: pip install cryptography
"""
import base64, hashlib, json, re, struct, sys, urllib.request
from pathlib import Path
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

CATALOG = Path(__file__).resolve().parent.parent / "backend" / "catalog.json"


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Orbit"})
    return urllib.request.urlopen(request, timeout=60)


def feed_url_ok(app):
    """A release of the app's own repository, or latest.json on its feed branch."""
    releases = f"https://github.com/{app['repo']}/releases/"
    branch = f"https://raw.githubusercontent.com/{app['repo']}/refs/heads/feed/latest.json"
    url = app["feed"]["url"]
    return url.startswith(releases) or (app["feed"]["kind"] == "tauri" and url == branch)


def released(app):
    with get(f"https://github.com/{app['repo']}/releases/latest") as r:      # /releases/tag/... once there is one
        return "/releases/tag/" in r.url


def rsa_ok(data, signature, modulus, exponent):
    size = (modulus.bit_length() + 7) // 8
    info = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(data).digest()
    expected = b"\0\1" + b"\xff" * (size - len(info) - 3) + b"\0" + info
    return len(signature) == size and pow(int.from_bytes(signature, "big"), exponent, modulus).to_bytes(size, "big") == expected


def minisign_ok(path, signature, key):
    """Tauri's updater signature: base64 of a minisign file, over the BLAKE2b-512 of the download."""
    public = base64.b64decode(base64.b64decode(key).decode().splitlines()[1])
    lines = base64.b64decode(signature).decode().splitlines()
    sig, final = base64.b64decode(lines[1]), base64.b64decode(lines[3])
    if sig[:2] != b"ED" or sig[2:10] != public[2:10]:
        return False
    checker, digest = Ed25519PublicKey.from_public_bytes(public[10:]), hashlib.blake2b(digest_size=64)
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    checker.verify(sig[10:], digest.digest())
    checker.verify(final, sig[10:] + lines[2].removeprefix("trusted comment: ").encode())
    return True


def apk_cert(path):
    """SHA-256 of the signing certificate in an APK (signature scheme v2 or v3)."""
    d = Path(path).read_bytes()
    end = d.rfind(b"PK\5\6")
    directory = struct.unpack("<I", d[end + 16:end + 20])[0]
    size = struct.unpack("<Q", d[directory - 24:directory - 16])[0]
    at, u32 = directory - size, lambda b, o: struct.unpack("<I", b[o:o + 4])[0]
    while at < directory - 24:
        n = struct.unpack("<Q", d[at:at + 8])[0]
        if u32(d, at + 8) in (0x7109871A, 0xF05368C0):
            signed = d[at + 24:at + 8 + n]          # first signer's signed data
            certs = signed[4 + u32(signed, 0):]
            return hashlib.sha256(certs[8:8 + u32(certs, 4)]).hexdigest()
        at += 8 + n


def read_feed(app):
    """-> version, {platform: {url, sha256, signature}}"""
    f, out = app["feed"], {}
    if not feed_url_ok(app):
        raise ValueError("the feed is outside the app's repository")
    raw = get(f["url"]).read()
    if f["kind"] == "vortexmc":
        Ed25519PublicKey.from_public_bytes(base64.b64decode(f["ed25519"])).verify(base64.b64decode(get(f["signature_url"]).read()), raw)
        j = json.loads(raw)
        base = f"https://github.com/{app['repo']}/releases/download/v{j['version']}/"
        return j["version"], {p: {"url": base + j["assets"][v["key"]]["name"], "sha256": j["assets"][v["key"]]["sha256"]} for p, v in app["platforms"].items()}
    if f["kind"] == "ledger":
        j = json.loads(raw)
        return f"{j['versionName']}.{j['versionCode']}", {"android": {"url": j["apk"], "sha256": j["sha256"]}}
    if f["kind"] == "sums":
        if not rsa_ok(raw, get(f["signature_url"]).read(), int(f["rsa_modulus"], 16), f["rsa_exponent"]):
            raise InvalidSignature
        sums = dict(reversed(l.split("  ", 1)) for l in raw.decode().splitlines())
        with get(f"https://github.com/{app['repo']}/releases/latest") as r:      # redirects to the newest tag
            version = re.search(app["tag"], r.url.rsplit("/", 1)[1]).group(1)
        base = f"https://github.com/{app['repo']}/releases/download/v{version}/"
        return version, {p: {"url": base + v["key"], "sha256": sums[v["key"]]} for p, v in app["platforms"].items()}
    j = json.loads(raw)                                                           # Tauri's updater format
    return j["version"], {p: {"url": (q := j["platforms"][v["key"]])["url"], "sha256": q.get("sha256"), "signature": q["signature"]} for p, v in app["platforms"].items()}


def check_file(app, platform, info, path):
    sha = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    marks = []
    if info.get("sha256"):
        marks.append("sha256 " + ("ok" if sha == info["sha256"] else "WRONG"))
    if info.get("signature"):
        try: good = minisign_ok(path, info["signature"], app["feed"]["minisign"])
        except InvalidSignature: good = False
        marks.append("signature " + ("ok" if good else "WRONG"))
    if want := app["platforms"][platform].get("cert_sha256"):
        marks.append("certificate " + ("ok" if apk_cert(path) == want else "WRONG"))
    return ", ".join(marks)


def main(argv):
    apps, bad = {a["id"]: a for a in json.loads(CATALOG.read_text())["apps"]}, False
    if argv[:1] == ["--file"]:
        app = apps[argv[1]]
        print(check_file(app, argv[2], read_feed(app)[1][argv[2]], argv[3]))
        return 0
    folder = Path(argv[1]) if argv[:1] == ["--files"] else None
    for app in apps.values():
        try:
            version, files = read_feed(app)
        except Exception as error:                                                # one broken feed must not hide the rest
            if getattr(error, "code", None) == 404 and "raw.githubusercontent" in app["feed"]["url"] and not released(app):
                print(f"{app['name']:9} not released yet"); continue
            print(f"{app['name']:9} FAILED: {type(error).__name__} {error}"); bad = True; continue
        signed = {"vortexmc": "signed feed", "sums": "signed list", "tauri": "signed files", "ledger": "checksum only"}[app["feed"]["kind"]]
        print(f"{app['name']:9} {version:9} {signed}")
        for platform, info in files.items():
            with get(info["url"]) as r: size = int(r.headers["Content-Length"])  # closed before the body is read
            line = f"    {platform:12} {size / 1e6:6.1f} MB  {info['url'].rsplit('/', 1)[1]}"
            if folder:
                folder.mkdir(parents=True, exist_ok=True)
                target = folder / f"{app['id']}-{info['url'].rsplit('/', 1)[1]}"
                with get(info["url"]) as r, open(target, "wb") as out:
                    while chunk := r.read(1 << 20): out.write(chunk)
                mark = check_file(app, platform, info, target); line += "  " + mark; bad |= "WRONG" in mark
            print(line)
    return int(bad)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
