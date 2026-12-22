"""
Move encrypted files between the Mac and the night job on GitHub.

Both files are assets of one draft release. The Mac writes to-cloud.enc (the
wiki text), and the job writes from-cloud.enc (the results). Fernet encrypts
and also detects any change to a file. See docs/saved-posts-pipeline/ (ADR 1, 10).
"""
from __future__ import annotations

import gzip
import json
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

from cryptography.fernet import Fernet

ROOT = Path(__file__).resolve().parents[1]
TAG = "wiki-sync"
TO_CLOUD = "to-cloud.enc"
FROM_CLOUD = "from-cloud.enc"
KEY_NAME = "WIKI_SYNC_KEY"

FOLDERS = ("cs", "science", "humanities", "concepts", "lectures", "sources")
META_FILES = ("aliases.json", "saved_posts.jsonl", "wiki-standards.md", "system-insights.md", "preferences.json")


def encrypt(data: dict) -> bytes:
    # mtime=0 and sort_keys give the same bytes for the same data before encryption
    raw = gzip.compress(json.dumps(data, ensure_ascii=False, sort_keys=True).encode("utf-8"), mtime=0)
    return Fernet(os.environ[KEY_NAME].encode()).encrypt(raw)


def decrypt(blob: bytes) -> dict:
    return json.loads(gzip.decompress(Fernet(os.environ[KEY_NAME].encode()).decrypt(blob)))


def pack_wiki(vault: Path) -> dict[str, str]:
    """The text the job needs: relative path to content. No images, chats or logs."""
    wiki = vault / "_wiki"
    files = [f for folder in FOLDERS for f in sorted((wiki / folder).glob("*.md"))]
    files += [wiki / "meta" / name for name in META_FILES if (wiki / "meta" / name).exists()]
    return {str(f.relative_to(vault)): f.read_text(encoding="utf-8") for f in files}


def unpack_wiki(files: dict[str, str], vault: Path) -> None:
    root = vault.resolve()
    for name, text in files.items():
        path = (root / name).resolve()
        if root not in path.parents:
            raise ValueError("a file path leaves the wiki folder")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


def _gh(*args: str) -> str:
    # The error text is not shown: the job's log is public.
    done = subprocess.run(["gh", *args], cwd=ROOT, capture_output=True, text=True, timeout=180)
    if done.returncode != 0:
        raise RuntimeError(f"gh {args[0]} {args[1]} failed")
    return done.stdout


def download(name: str) -> Optional[bytes]:
    """The asset, or None if the release does not hold it. Other problems raise."""
    assets = json.loads(_gh("release", "view", TAG, "--json", "assets"))["assets"]
    if name not in {a["name"] for a in assets}:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        _gh("release", "download", TAG, "--pattern", name, "--dir", tmp)
        return (Path(tmp) / name).read_bytes()


def upload(name: str, blob: bytes) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / name
        path.write_bytes(blob)
        _gh("release", "upload", TAG, str(path), "--clobber")
