"""
The night job for saved posts.

  python backend/nightly.py --cloud    # on GitHub: judge new bookmarks, store encrypted results
  python backend/nightly.py --apply    # on the Mac: add the results, send a new wiki copy
  python backend/nightly.py --setup    # on the Mac, once: key, GitHub secrets, draft release, hourly apply

The GitHub log is public, so --cloud prints only counts and error types.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import io
import json
import logging
import os
import plistlib
import shutil
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.fernet import Fernet

import cloud_sync
import memory_store
import saved_posts

LIMIT = 15
STALE_AFTER = timedelta(days=3)
SECRETS = ("ANTHROPIC_API_KEY", "TAVILY_API_KEY", *saved_posts.X_KEYS, cloud_sync.KEY_NAME)
AGENT = "com.saketh.sakethwiki.nightly-apply"


def _post_id(url: str) -> str:
    return url.rsplit("/", 1)[-1]


# ── on GitHub ────────────────────────────────────────────────────────────────

def run_cloud() -> dict:
    """Judge new bookmarks. Results wait in from-cloud.enc until the Mac's ledger holds them."""
    wiki_copy = cloud_sync.download(cloud_sync.TO_CLOUD)
    if wiki_copy is None:
        raise RuntimeError("no wiki copy")
    cloud_sync.unpack_wiki(cloud_sync.decrypt(wiki_copy), saved_posts._vault())
    (saved_posts._vault() / "_wiki" / "meta").mkdir(parents=True, exist_ok=True)
    memory_store.initialize()
    memory_store.sync_index()

    applied = saved_posts.read_ledger()
    earlier = cloud_sync.download(cloud_sync.FROM_CLOUD)
    waiting = [r for r in cloud_sync.decrypt(earlier)["results"] if _post_id(r["url"]) not in applied] if earlier else []
    known = set(applied) | {_post_id(r["url"]) for r in waiting}
    new, error = [], ""
    try:
        urls = [u for u in saved_posts.fetch_bookmarks(LIMIT) if _post_id(u) not in known]
        with ThreadPoolExecutor(max_workers=4) as pool:
            new = list(pool.map(saved_posts.review_post, urls))
        error = next((r["reason"] for r in new if r["reason"].startswith("SearchError")), "")
    except saved_posts.XError as e:
        error = str(e)   # encrypted with the results; the Mac shows it
    judged = [r for r in new if r["action"] not in ("failed", "waiting")]   # these are tried again tomorrow
    cloud_sync.upload(cloud_sync.FROM_CLOUD, cloud_sync.encrypt({
        "ran_at": datetime.now(timezone.utc).isoformat(), "error": error, "results": judged + waiting}))
    return {"new": dict(Counter(r["action"] for r in new)), "waiting_for_mac": len(judged + waiting),
            "waiting_for_searches": sum(r["action"] == "waiting" for r in new), "service_error": bool(error)}


def cloud_main() -> int:
    logging.disable(logging.CRITICAL)
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            counts = run_cloud()
    except Exception as e:
        print(f"Night job failed: {type(e).__name__}")   # never the message: it can hold wiki text or links
        return 1
    print(json.dumps(counts))
    return 1 if counts["service_error"] else 0   # a failed run makes GitHub send you an email


# ── on the Mac ───────────────────────────────────────────────────────────────

def _state_file() -> Path:
    return saved_posts._vault() / "_wiki" / "meta" / "cloud_sync.json"


def _notify(text: str) -> None:
    script = 'on run a\ndisplay notification (item 1 of a) with title "SakethWiki"\nend run'
    subprocess.run(["osascript", "-e", script, text], capture_output=True)


def run_apply() -> list[dict]:
    """Add the waiting results, then send a new wiki copy if the wiki changed."""
    state = json.loads(_state_file().read_text(encoding="utf-8")) if _state_file().exists() else {}
    blob = cloud_sync.download(cloud_sync.FROM_CLOUD)
    todo, problem = [], ""
    if blob:
        cloud = cloud_sync.decrypt(blob)
        ledger = saved_posts.read_ledger()
        todo = [r for r in cloud["results"] if _post_id(r["url"]) not in ledger and not saved_posts.saved_source(r["url"])]
        saved_posts.save_all(todo)
        problem = cloud["error"]
        if datetime.now(timezone.utc) - datetime.fromisoformat(cloud["ran_at"]) > STALE_AFTER:
            problem = "The night job has not run for 3 days. Check the Actions tab on GitHub."
    held = sum(r["action"] == "hold" for r in todo)
    if held:
        _notify(f"{held} saved post(s) conflict with your wiki and need your review.")
    today = datetime.now().date().isoformat()
    if problem and state.get("warned") != today:
        _notify(problem)
        state["warned"] = today

    files = cloud_sync.pack_wiki(saved_posts._vault())
    digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    if digest != state.get("sent"):
        cloud_sync.upload(cloud_sync.TO_CLOUD, cloud_sync.encrypt(files))
        state["sent"] = digest
    _state_file().write_text(json.dumps(state), encoding="utf-8")
    return todo


def _agent_plist() -> dict:
    log = str(Path.home() / "Library" / "Logs" / "sakethwiki-nightly.log")
    return {
        "Label": AGENT,
        "ProgramArguments": [sys.executable, str(Path(__file__).resolve()), "--apply"],
        "EnvironmentVariables": {"PATH": f"{Path(shutil.which('gh')).parent}:/usr/bin:/bin"},
        "StartInterval": 3600,   # a run missed during sleep happens on wake
        "RunAtLoad": True,
        "StandardOutPath": log,
        "StandardErrorPath": log,
    }


def setup() -> None:
    """Prepare GitHub and this Mac. Safe to run again. Never prints a secret."""
    if not os.environ.get(cloud_sync.KEY_NAME):
        key = Fernet.generate_key().decode()
        saved_posts.set_env_values(saved_posts.ENV_FILE, {cloud_sync.KEY_NAME: key})
        os.environ[cloud_sync.KEY_NAME] = key
        print("Made a new encryption key and saved it in .env.")
    saved_posts._require_keys(SECRETS)
    for name in SECRETS:
        subprocess.run(["gh", "secret", "set", name], cwd=cloud_sync.ROOT, input=os.environ[name],
                       text=True, check=True, capture_output=True)   # by stdin, so no value shows in the process list
    print(f"Stored {len(SECRETS)} secrets in GitHub.")
    releases = json.loads(cloud_sync._gh("release", "list", "--json", "tagName"))
    if cloud_sync.TAG not in {r["tagName"] for r in releases}:
        cloud_sync._gh("release", "create", cloud_sync.TAG, "--draft", "--title", "Wiki sync",
                       "--notes", "Encrypted files for the night job.")
    run_apply()
    print("Sent the encrypted wiki copy to a draft release.")
    plist = Path.home() / "Library" / "LaunchAgents" / f"{AGENT}.plist"
    plist.write_bytes(plistlib.dumps(_agent_plist()))
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{AGENT}"], capture_output=True)
    subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(plist)], check=True)
    print("This Mac now adds new results every hour while it is awake.")


def main() -> int:
    ap = argparse.ArgumentParser(description="Night job for saved posts.")
    mode = ap.add_mutually_exclusive_group(required=True)
    for name in ("cloud", "apply", "setup"):
        mode.add_argument(f"--{name}", action="store_true")
    args = ap.parse_args()
    if args.cloud:
        return cloud_main()
    if args.setup:
        setup()
        return 0
    done = run_apply()
    print(datetime.now().isoformat(timespec="seconds"), dict(Counter(r["action"] for r in done)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
