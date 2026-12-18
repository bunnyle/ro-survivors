"""Fill in the Service Worker's cache versions from the files being served.

The sw.js kept in git holds placeholders instead of hashes. Every change to a
shipped file used to rewrite the same two generated lines, so any two branches
conflicted there. The real values are now computed whenever the game is served:
by serve_local.py on request, and by scripts/stage-pages.mjs when publishing.

    python3 scripts/precache.py --root DIR   # print DIR/sw.js with its values filled in
"""

import argparse
import base64
import hashlib
import json
import re
from pathlib import Path
import sys


SHELL_TOKEN = "ro-shell-__SHELL__"
ASSETS_TOKEN = "ro-assets-__ASSETS__"
PRECACHE_TOKEN = "atob('__PRECACHE__')"
RELEASE_TOKEN = "'__RELEASE__'"
TOKENS = (SHELL_TOKEN, ASSETS_TOKEN, PRECACHE_TOKEN, RELEASE_TOKEN)

# Top-level files that are not part of the game page's offline shell.
NOT_SHELL = {"sw.js", "status.json"}


class TemplateError(ValueError):
    pass


def shell_paths(root):
    """The page, its build output, icons, vendored scripts and every top-level script, style and config."""
    root = Path(root)
    names = {"index.html"}
    names.update(path.name for path in root.iterdir()
                 if path.is_file() and path.suffix in {".js", ".css", ".json"} and path.name not in NOT_SHELL)
    for folder, suffixes in (("build", None), ("extensions", {".js", ".css", ".json"}),
                             ("splash/phone", {".png", ".svg"}),
                             ("app-icons", None), ("vendor", {".js"})):
        directory = root / folder
        if directory.is_dir():
            names.update(path.relative_to(root).as_posix() for path in directory.rglob("*")
                         if path.is_file() and not path.name.startswith(".") and (suffixes is None or path.suffix in suffixes))
    return sorted(names)


def shell_manifest(root):
    """Hash each response for HTTP cache reuse, and the entire shell for invalidation."""
    root = Path(root)
    entries, digest = [], hashlib.sha256()
    for name in shell_paths(root):
        body = (root / name).read_bytes()
        # Local test servers can override the connection settings at request time.
        if name.endswith("-config.json"):
            entries.append([name, len(body)])
        else:
            entries.append([name, len(body), hashlib.sha256(body).hexdigest()])
        digest.update(name.encode())
        digest.update(b"\0")
        digest.update(body)
    return entries, digest.hexdigest()[:12]


def manifest_hash(path):
    """Match JSON.stringify on manifest data, including integer item keys."""
    def key_order(pair):
        key = pair[0]
        if re.fullmatch(r"0|[1-9][0-9]{0,9}", key):
            return min(int(key), 2**32 - 1)
        return 2**32 - 1

    # JS enumerates array-index keys first and leaves other keys in input order.
    manifest = json.loads(path.read_text(), object_pairs_hook=lambda pairs: dict(sorted(pairs, key=key_order)))
    body = json.dumps(manifest, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def startup_manifest(root):
    """Also cover the first visit, when the page can load before clients.claim()."""
    index = root / "assets/startup-packs.json"
    if not index.is_file():
        if (root / "standalone-startup-assets.js").is_file():
            raise TemplateError("Missing startup-packs.json. Run npm run build:startup.")
        return []
    try:
        data = json.loads(index.read_text())
    except ValueError as error:
        raise TemplateError("Invalid startup-packs.json") from error
    if not isinstance(data, dict) or data.get("version") not in (1, 2):
        raise TemplateError("Invalid startup-packs.json")
    legacy = data["version"] == 1
    group = data if legacy else data.get("startup")
    packs = group.get("packs") if isinstance(group, dict) else None
    if not isinstance(packs, list) or not 1 <= len(packs) <= 32:
        raise TemplateError("Invalid startup-packs.json pack list")
    names = {"assets/manifest.json": None, "assets/startup-packs.json": None}
    suffix = "json" if legacy else "bin"
    for pack in packs:
        digest = pack.get("sha256") if isinstance(pack, dict) else None
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise TemplateError("Invalid startup pack hash")
        name = f"packs/startup-{digest[:16]}.{suffix}"
        if pack.get("file") != name or "assets/" + name in names:
            raise TemplateError("Invalid startup pack path in startup-packs.json")
        names["assets/" + name] = digest
    entries = []
    for name, expected in names.items():
        body = (root / name).read_bytes()
        actual = hashlib.sha256(body).hexdigest()
        if expected and actual != expected:
            raise TemplateError(f"Corrupt startup pack: {name}")
        entries.append([name, len(body), actual])
    if data.get("manifestHash") != manifest_hash(root / "assets/manifest.json"):
        raise TemplateError("Stale startup-packs.json manifestHash. Run npm run build:startup.")
    return entries


def asset_identity(folder):
    """Version cache-first resources by their bytes, even with unchanged URLs."""
    digest = hashlib.sha256()
    for path in sorted(path for path in Path(folder).rglob("*") if path.is_file() and not path.name.startswith(".")):
        digest.update(path.relative_to(folder).as_posix().encode())
        digest.update(b"\0")
        with path.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
    return digest.hexdigest()[:12]


def release_version(root):
    """The release.json version. Players in game are told about an update only when it changes."""
    path = Path(root) / "release.json"
    if not path.is_file():
        return ""
    try:
        version = json.loads(path.read_text()).get("version")
    except (ValueError, AttributeError) as error:
        raise TemplateError(f"release.json is not a valid release: {error}") from error
    return version.strip() if isinstance(version, str) else ""


def check_template(source):
    for token in TOKENS:
        if source.count(token) != 1:
            raise TemplateError(
                f"sw.js must contain {token} exactly once. Its cache versions are filled in when the game is "
                "served or published; restore the placeholders instead of committing generated values.")


def render(root):
    """Return root/sw.js with its shell manifest, shell identity, asset revision and release version filled in."""
    root = Path(root)
    source = (root / "sw.js").read_text()
    check_template(source)
    entries, shell = shell_manifest(root)
    entries.extend(startup_manifest(root))
    payload = base64.b64encode(json.dumps(entries, separators=(",", ":")).encode()).decode()
    return (source
            .replace(SHELL_TOKEN, "ro-shell-" + shell)
            .replace(ASSETS_TOKEN, "ro-assets-" + asset_identity(root / "assets"))
            .replace(PRECACHE_TOKEN, "atob('" + payload + "')")
            .replace(RELEASE_TOKEN, json.dumps(release_version(root))))


def inputs_signature(root):
    """Sizes and modification times of every file render() reads, to know when a cached result is stale."""
    root = Path(root)
    files = [root / "sw.js", *(root / name for name in shell_paths(root))]
    assets = root / "assets"
    if assets.is_dir():
        files += sorted(path for path in assets.rglob("*") if path.is_file() and not path.name.startswith("."))
    signature = []
    for path in files:
        stat = path.stat()
        signature.append((path.relative_to(root).as_posix(), stat.st_size, stat.st_mtime_ns))
    return tuple(signature)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, required=True, help="game folder that holds sw.js")
    args = parser.parse_args()
    try:
        sys.stdout.write(render(args.root))
    except (TemplateError, OSError) as error:
        print(f"Cannot generate sw.js: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
