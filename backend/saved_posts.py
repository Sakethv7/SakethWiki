"""
Saved posts: read your X bookmarks and add the useful ones to the wiki.

Each changed page is copied first, and each save can be undone.
See docs/saved-posts-pipeline/.

  backend/venv/bin/python backend/saved_posts.py --x-login              # once
  backend/venv/bin/python backend/saved_posts.py --dry-run --limit 15
  backend/venv/bin/python backend/saved_posts.py --save --limit 15
  backend/venv/bin/python backend/saved_posts.py --undo <post id>
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qsl, quote

import httpx

import capture_compare
import fact_check
import llm_client
import main as wiki
import memory_store
import page_match
import queue_manager
import vault_reader

X_API = "https://api.x.com/2"
X_OAUTH = "https://api.x.com/oauth"
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
X_KEYS = ("X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_TOKEN_SECRET")
MAX_READS = 3   # the extractor changes its mind about short posts
MAX_IMAGES = 8
MAX_CLIP_SECONDS = 600   # for each post
MAX_FRAMES = 12          # for each post
MAX_CLIP_BYTES = 200_000_000   # 10 minutes at CLIP_BITRATE is 165 MB
CLIP_BITRATE = 2_200_000   # X's 720p file. Text in the 360p file is too small to read.
CLIP_TIMEOUT = 300
MAX_POINTS = 15   # the model sometimes writes more than the rule allows
SOURCE_CHARS = 40_000   # the most text the extractor reads: an X article or the speech of a long clip
POINT_RULE = (
    "one bullet for each distinct idea that the author states, from 1 to 15 bullets. If the source is a list, for example 7 designs, "
    "give each item its own bullet. Never add a bullet to reach a number. Ignore promotion: requests to follow or share, courses, "
    "products and newsletters. Each bullet 1-2 sentences, in neutral, precise technical prose (no first-person, no 'I learned'). "
    "State facts and mechanisms directly.")
CLIP_RULE = ("If the posts explain more than the clip, the clip is only an example. Then the title, the page name and the key bullet "
             "are about the posts, and the subject of the example gets no bullet.")
SMALL_WORDS = {"and", "as", "for", "from", "in", "of", "on", "the", "to", "vs", "with"}   # in page names
SHORT_POST_CHARS = 400   # a post shorter than this that links out is mostly a pointer to the article
_one_clip = threading.Lock()   # the speech step uses all processor cores


class XError(Exception):
    """X refused a request, or the keys are missing."""


# ── X ────────────────────────────────────────────────────────────────────────

def _q(value: str) -> str:
    return quote(str(value), safe="")


def sign(method: str, url: str, params: dict[str, str], consumer_secret: str, token_secret: str) -> str:
    """OAuth 1.0a HMAC-SHA1 signature over the sorted request and oauth_ parameters."""
    pairs = "&".join(f"{_q(k)}={_q(v)}" for k, v in sorted(params.items()))
    base = "&".join([method, _q(url), _q(pairs)])
    key = f"{_q(consumer_secret)}&{_q(token_secret)}"
    return base64.b64encode(hmac.new(key.encode(), base.encode(), hashlib.sha1).digest()).decode()


def _signed_request(method: str, url: str, params: dict[str, str], token_secret: str = "",
                    **oauth_extra: str) -> httpx.Response:
    oauth = {
        "oauth_consumer_key": os.environ["X_API_KEY"],
        "oauth_nonce": secrets.token_hex(16),
        "oauth_timestamp": str(int(time.time())),
        "oauth_signature_method": "HMAC-SHA1",
        "oauth_version": "1.0",
        **oauth_extra,
    }
    oauth["oauth_signature"] = sign(method, url, {**oauth, **params}, os.environ["X_API_SECRET"], token_secret)
    header = "OAuth " + ", ".join(f'{_q(k)}="{_q(v)}"' for k, v in oauth.items())
    return httpx.request(method, url, params=params, headers={"Authorization": header}, timeout=20)


def _require_keys(names: tuple[str, ...]) -> None:
    missing = [k for k in names if not os.environ.get(k)]
    if missing:
        raise XError(f"Missing in .env: {', '.join(missing)}")


def _x_get(path: str, params: dict[str, str]) -> dict:
    _require_keys(X_KEYS)
    resp = _signed_request("GET", f"{X_API}{path}", params, os.environ["X_ACCESS_TOKEN_SECRET"],
                           oauth_token=os.environ["X_ACCESS_TOKEN"])
    if resp.status_code == 401:
        raise XError("X refused the access token (401). Run: backend/venv/bin/python backend/saved_posts.py --x-login")
    if resp.status_code == 402:
        raise XError("Your X API credit is used up (402). Add credit at https://console.x.com")
    if resp.status_code != 200:
        raise XError(f"X returned {resp.status_code} for {path}: {resp.text[:200]}")
    return resp.json()


def _form_reply(resp: httpx.Response, step: str) -> dict[str, str]:
    if resp.status_code != 200:
        raise XError(f"X sign-in failed at '{step}' ({resp.status_code}): {resp.text[:200]}")
    return dict(parse_qsl(resp.text))


def set_env_values(path: Path, values: dict[str, str]) -> None:
    """Replace values in a .env file. Other lines stay as they are."""
    lines = path.read_text(encoding="utf-8").splitlines()
    left = dict(values)
    for i, line in enumerate(lines):
        name = line.split("=", 1)[0].strip()
        if "=" in line and name in left:
            lines[i] = f"{name}={left.pop(name)}"
    lines += [f"{k}={v}" for k, v in left.items()]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def x_login() -> None:
    """Create a read-only access token through X's PIN sign-in and store it in .env."""
    _require_keys(X_KEYS[:2])
    first = _form_reply(_signed_request("POST", f"{X_OAUTH}/request_token", {"x_auth_access_type": "read"},
                                        oauth_callback="oob"), "start")
    link = f"{X_OAUTH}/authorize?oauth_token={first['oauth_token']}"
    print(f"Opening X. If no page opens, use this link:\n{link}\n")
    webbrowser.open(link)
    pin = input("Click Authorize app, then type the PIN here: ").strip()
    final = _form_reply(_signed_request("POST", f"{X_OAUTH}/access_token", {}, first["oauth_token_secret"],
                                        oauth_token=first["oauth_token"], oauth_verifier=pin), "PIN")
    values = {"X_ACCESS_TOKEN": final["oauth_token"], "X_ACCESS_TOKEN_SECRET": final["oauth_token_secret"]}
    set_env_values(ENV_FILE, values)
    print(f"Saved the new access token for @{final.get('screen_name', '?')} in .env.")


def fetch_bookmarks(limit: int) -> list[str]:
    """URLs of your newest bookmarks, newest first."""
    user_id = _x_get("/users/me", {})["data"]["id"]
    urls: list[str] = []
    page_token = None
    while len(urls) < limit:
        params = {"max_results": str(min(limit - len(urls), 100))}
        if page_token:
            params["pagination_token"] = page_token
        body = _x_get(f"/users/{user_id}/bookmarks", params)
        # fxtwitter and X both resolve a post by id, so the name in the URL does not matter.
        urls += [f"https://x.com/i/status/{post['id']}" for post in body.get("data", [])]
        page_token = body.get("meta", {}).get("next_token")
        if not page_token:
            break
    return urls[:limit]


# ── one post ─────────────────────────────────────────────────────────────────

def linked_article(post_text: str) -> str | None:
    """The first outside link of a short post, else None."""
    body, _, links = post_text.partition("\n\nReferenced links:\n")
    own_text = body.split("\n\n", 1)[-1]
    first = re.search(r"https?://\S+", links)
    return first.group(0) if first and len(own_text) < SHORT_POST_CHARS else None


def saved_source(url: str) -> str | None:
    """Name of the source record that already holds this post, else None.

    Matches on the post id: bookmarks give x.com/i/status/<id>, older records
    hold x.com/<user>/status/<id> or twitter.com.
    """
    post_id = url.rsplit("/", 1)[-1]
    sources = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault")) / "_wiki" / "sources"
    pattern = re.compile(rf"/status/{post_id}(?!\d)")
    for f in sorted(sources.glob("*.md")):
        if pattern.search(f.read_text(encoding="utf-8")):
            return f.stem
    return None


def _ask_service(url: str) -> dict:
    resp = httpx.get(f"https://api.fxtwitter.com/2/thread/{url.rsplit('/', 1)[-1]}",
                     headers={"User-Agent": "personal-wiki/1.0"}, timeout=20)
    resp.raise_for_status()
    return resp.json()


def with_quoted_article(post: dict) -> dict:
    """The service gives only the title of a quoted X article, so read the quoted post itself."""
    quoted = post.get("quote") or {}
    article = quoted.get("article")
    if not article or (article.get("content") or {}).get("blocks"):
        return post
    try:
        full = _ask_service(quoted["url"])["status"]
    except httpx.HTTPError:
        return post   # the post itself is still usable
    return {**post, "quote": {**full, "text": wiki._tweet_text(full)}}


def read_thread(url: str) -> list[dict]:
    """The post and the other posts of its author in the same thread, oldest first."""
    body = _ask_service(url)
    author = body["status"]["author"]["id"]
    posts = [p for p in body.get("thread") or [body["status"]] if p["author"]["id"] == author]
    if not posts:
        raise ValueError("the thread is empty")
    return [with_quoted_article(p) for p in sorted(posts, key=lambda p: int(p["id"]))]


def handled_with(post_id: str, thread: list[str]) -> str | None:
    """The other post of this thread that was already handled, else None."""
    for row in read_ledger().values():
        if row["id"] != post_id and {row["id"], *row.get("thread", [])} & set(thread):
            return row["id"]
    return next((i for i in thread if i != post_id and saved_source(f"https://x.com/i/status/{i}")), None)


def post_clips(posts: list[dict]) -> list[dict]:
    """Videos of the posts and of the posts they quote, in order."""
    return [v for post in posts for t in (post, post.get("quote") or {}) for v in (t.get("media") or {}).get("videos") or []]


def _seconds(clip: dict) -> int:
    return max(1, round(clip.get("duration") or 0))   # X gives some short loops a length of 0


def clip_url(clip: dict) -> str | None:
    """The 720p MP4 file on X's video server, or the best smaller one."""
    files = [f for f in clip.get("formats") or [] if f.get("container") == "mp4" and f["url"].startswith("https://video.twimg.com/")]
    small = [f for f in files if (f.get("bitrate") or 0) <= CLIP_BITRATE]
    return max(small, key=lambda f: f.get("bitrate") or 0)["url"] if small else None


def download_clip(url: str, path: Path) -> bool:
    """False if the file is too large. Raises on a network error, so the post is tried again."""
    size = 0
    with httpx.stream("GET", url, headers={"User-Agent": "personal-wiki/1.0"}, timeout=60) as resp, open(path, "wb") as f:
        resp.raise_for_status()
        for chunk in resp.iter_bytes():
            size += len(chunk)
            if size > MAX_CLIP_BYTES:
                return False
            f.write(chunk)
    return True


def read_clip(path: Path, frames: int) -> dict | None:
    """Open a stranger's video in a process that gets no keys. None if the file cannot be read.

    Raises if the helper itself does not work, for example if its packages or its model are missing.
    """
    helper = [sys.executable, "-I", str(Path(__file__).with_name("clips.py")), str(path), "--frames", str(frames)]
    try:
        done = subprocess.run(helper, env={}, capture_output=True, text=True, timeout=CLIP_TIMEOUT)
    except subprocess.TimeoutExpired:
        return None
    if done.returncode < 0:   # the file crashed it
        return None
    if done.returncode:
        raise RuntimeError(f"the clip reader does not work: {(done.stderr.strip().splitlines() or ['no message'])[-1]}")
    return json.loads(done.stdout)


def _clip_text(clip: dict, read: dict) -> str:
    said = "\n".join(f"[{line['at'] // 60}:{line['at'] % 60:02d}] {line['text']}" for line in read["transcript"])
    speech = f"Automatic transcript of the clip. It can mishear names:\n{said}" if said else "The clip has no speech."
    return f"Video clip of {_seconds(clip)} s.\n{speech}"


def clip_material(posts: list[dict]) -> tuple[str, list[dict], int]:
    """(text, frames, seconds not watched) of the clips in these posts."""
    clips, fits, used = post_clips(posts), [], 0
    for clip in clips:
        if used + _seconds(clip) <= MAX_CLIP_SECONDS and clip_url(clip):
            fits.append(clip)
            used += _seconds(clip)
    texts, frames, watched = [], [], 0
    for clip in fits[:MAX_FRAMES]:
        with tempfile.TemporaryDirectory() as folder, _one_clip:
            path = Path(folder) / "clip.mp4"
            read = read_clip(path, MAX_FRAMES // min(len(fits), MAX_FRAMES)) if download_clip(clip_url(clip), path) else None
        if read:
            texts.append(_clip_text(clip, read))
            frames += [{"data": f, "mediaType": "image/jpeg"} for f in read["frames"]]
            watched += _seconds(clip)
    return "\n\n".join(texts), frames, sum(map(_seconds, clips)) - watched


def thread_text(posts: list[dict]) -> str:
    texts = [wiki._tweet_text(p) for p in posts]
    text = "\n\n---\n\n".join(texts)
    short = sum(len(p.get("text") or "") for p in posts) < SHORT_POST_CHARS
    article = next((a for t in texts if (a := linked_article(t))), None) if short else None
    if article:
        try:
            text += f"\n\nLinked article ({article}):\n" + wiki._fetch_url(article)
        except wiki.HTTPException:
            pass   # the post itself is still usable
    return text


def post_images(posts: list[dict]) -> list[dict]:
    """Photos of the posts and of the posts they quote, in the format the extractor takes."""
    photos = [p for post in posts for t in (post, post.get("quote") or {}) for p in (t.get("media") or {}).get("photos", [])]
    images, error = [], None
    for photo in photos[:MAX_IMAGES]:
        src = photo.get("url", "").split("?")[0]
        if not src.startswith("https://pbs.twimg.com/"):
            continue
        try:
            resp = httpx.get(src, params={"name": "medium"}, timeout=20)   # 1200 px: readable, far smaller than the original
            resp.raise_for_status()
        except httpx.HTTPError as e:
            error = e   # the other images and the text are still usable
            continue
        images.append({"data": base64.b64encode(resp.content).decode(),
                       "mediaType": resp.headers.get("content-type", "image/jpeg").split(";")[0]})
    if error and not images:   # never judge an image post without its images
        raise error
    return images


def decide(verdict: str, band: str) -> str:
    """The auto-save table of ADR 4."""
    if verdict != "ingest" or band == "duplicate":
        return "skip"
    return {"distinct": "create", "overlap": "append"}.get(band, "hold")


def extract_useful(text: str, images: list[dict], url: str) -> dict:
    """Extract a post. You bookmarked it, so one 'ingest' in 3 reads is enough to keep it.

    Two rejections end it early: noise is rejected every time.
    """
    pages = [p["name"] for p in vault_reader.list_concept_pages()]
    rejection, item = None, None
    for _ in range(MAX_READS):
        try:
            item = wiki._extract_with_sonnet(text, images, url, pages, bullet_rule_override=POINT_RULE,
                                             content_budget_override=SOURCE_CHARS)
        except wiki.HTTPException as e:
            if rejection or not _is_rejection(e):
                raise
            rejection = e
            continue
        if item.get("source_verdict", "ingest") == "ingest":
            break
    return item


_STATED_PROMPT = """Below are a source and numbered claims that a tool wrote from it.
Which claims does the source itself make?

Keep a claim if the source says it in its text or images, in any wording.
Drop a claim if it is only general knowledge, advice or an inference that the source does not give, even if it is true.
A source that only asks a question makes no claim about the answer.
Drop a claim that comments on the source, for example that the source is wrong or needs a check.

SOURCE
{source}

CLAIMS
{claims}

Return ONLY this JSON: {{"stated": [<numbers of the claims to keep>]}}"""


def stated_claims(claims: list[str], text: str, images: list[dict]) -> list[str]:
    """The claims that come from the post. The extractor fills thin posts with its own knowledge."""
    prompt = _STATED_PROMPT.format(source=text[:SOURCE_CHARS], claims="\n".join(f"{i}. {c}" for i, c in enumerate(claims, 1)))
    blocks = [{"type": "image", "source": {"type": "base64", "media_type": i["mediaType"], "data": i["data"]}} for i in images]
    raw = llm_client.complete(task="claim_source_check", model="claude-haiku-5-5", max_tokens=2000,
                              messages=[{"role": "user", "content": blocks + [{"type": "text", "text": prompt}]}])
    answer = re.search(r"\{.*?\}", raw, re.S)
    if not answer:
        raise ValueError(f"no claim list in the answer: {raw[:100]}")
    keep = {int(n) for n in json.loads(answer.group(0))["stated"]}
    return [c for i, c in enumerate(claims, 1) if i in keep]


def _is_rejection(e: wiki.HTTPException) -> bool:
    return e.status_code == 400 and str(e.detail).startswith("Content rejected")


def review_post(url: str) -> dict:
    """Extract and compare one post. Writes nothing. Never raises."""
    known = saved_source(url)
    if known:
        return {"url": url, "action": "skip", "title": known, "page": "", "reason": "This post is already in the wiki."}
    post_id = url.rsplit("/", 1)[-1]
    try:
        posts = read_thread(url)
        thread = [p["id"] for p in posts]
        other = handled_with(post_id, thread)
        total = sum(map(_seconds, post_clips(posts)))
        said, frames, missed = ("", [], total) if other else clip_material(posts)
        result = ({"url": url, "action": "skip", "title": "", "page": "", "reason": f"Post {other} of the same thread was already handled."}
                  if other else _judge(url, posts, said, frames))
    except Exception as e:
        return {"url": url, "action": "failed", "title": "", "page": "", "reason": f"{type(e).__name__}: {e}"[:200]}
    reason = f"{result['reason'].rstrip('. ')}. {missed} s of video were not watched." if missed else result["reason"]
    if "item" in result:
        result["item"].update(clip_seconds=missed, clip_transcript=said)
    return {**result, "reason": reason, "thread": thread, "clip_seconds": missed, "clip_watched": total - missed}


def _judge(url: str, posts: list[dict], said: str = "", frames: list[dict] | None = None) -> dict:
    """Extract, compare and check the joined posts of one thread."""
    try:
        text = thread_text(posts) + (f"\n\n---\n\n{CLIP_RULE}\n{said}" if said else "")
        if frames:
            text += f"\n\nThe last {len(frames)} attached images are frames of the video, in time order."
        photos = post_images(posts)
        images = photos + (frames or [])
        item = extract_useful(text, images, url)
        if item.get("source_verdict", "ingest") == "ingest":
            item["summary"] = stated_claims(item["summary"][:MAX_POINTS], text, images)
            if not item["summary"]:
                return {"url": url, "action": "skip", "title": item["title"], "page": "", "reason": "The post makes no claim of its own."}
    except wiki.HTTPException as e:
        return {"url": url, "action": "skip" if _is_rejection(e) else "failed", "title": "", "page": "", "reason": str(e.detail)}
    except Exception as e:
        return {"url": url, "action": "failed", "title": "", "page": "", "reason": f"{type(e).__name__}: {e}"[:200]}
    verdict = item.get("source_verdict", "ingest")
    report = capture_compare.build_report(item, pick=page_match.pick_page)
    action = decide(verdict, report["band"])
    reason = report["reason"] if verdict == "ingest" else f"Extractor verdict: {verdict}."
    if action != "skip" and report["band"] != "unknown":
        try:
            action, reason = check_facts(item, report, text)
        except fact_check.SearchLimit as e:
            return {"url": url, "action": "waiting", "title": item["title"], "page": "", "reason": str(e)}
        except Exception as e:   # no truth check, no save: tried again the next night
            return {"url": url, "action": "failed", "title": item["title"], "page": "", "reason": f"{type(e).__name__}: {e}"[:200]}
    if len(text) > SOURCE_CHARS:
        reason += f" Read the first {SOURCE_CHARS:,} of {len(text):,} characters."
    return {
        "url": url,
        "action": action,
        "title": item["title"],
        "images": len(photos),
        "page": report["target_page"] or item["suggested_page"],
        "reason": reason,
        "item": {**item, "url": url, "conflict_report": report},
    }


# ── facts ────────────────────────────────────────────────────────────────────

def _is_private(page: str, text: str) -> bool:
    """True if this page text comes from a private note: its section heading names a source that is not a web link."""
    sections = re.split(r"(?m)^(?=## \[)", page)
    private = [bool(re.match(r"## \[.*\]\((?!http)[^)]+\)", s)) for s in sections]
    found = [i for i, s in enumerate(sections) if capture_compare._norm(text) in capture_compare._norm(s)]
    # The top of the page is a summary of all sections, so one private section makes it private.
    return any(private[i] or (i == 0 and any(private)) for i in found) or not found


def check_facts(item: dict, report: dict, text: str) -> tuple[str, str]:
    """Check the claims that are not in the wiki yet. Updates the item and report. Returns (action, reason)."""
    target = report["target_page"]
    page = capture_compare.find_page_path(target).read_text(encoding="utf-8") if target else ""
    claims = report["claims"] or [{"claim": c, "verdict": "new", "page_quote": None} for c in item["summary"]]
    private = lambda quote: _is_private(page, quote)
    facts = fact_check.check_post(item["title"], [c for c in claims if c["verdict"] != "same"], text, private)
    for f in facts:
        if f["action"] == "correct_wiki":
            f["edits"] = fact_check.page_edits(page, f, private)
            if f["edits"]:
                page = fact_check.apply_edits(page, f["edits"])   # the next correction builds on this one
            else:
                f["action"] = "ask"
    by_claim = {f["claim"]: f for f in facts}
    dropped = {f["claim"] for f in facts if f["action"] == "leave_out" or (f["action"] == "correct_wiki" and f["post"] != "supported")}
    kept = [c for c in claims if c["claim"] not in dropped]
    for c in kept:
        if c["verdict"] != "same" and by_claim[c["claim"]]["action"] != "ask":
            c["verdict"] = "new"   # the check settled the disagreement
    item["facts"] = facts
    item["summary"] = [c["claim"] for c in kept]
    if report["claims"]:
        report["claims"] = kept
    return _fact_outcome(facts, report)


def _fact_outcome(facts: list[dict], report: dict) -> tuple[str, str]:
    count = Counter(f["action"] for f in facts)
    notes = [_evidence(f) for f in facts if f["action"] in ("ask", "leave_out", "correct_wiki", "save_both")]
    reason = " ".join([f"Checked {len(facts)} claim(s): {', '.join(f'{n} {a}' for a, n in count.items())}.", *notes])
    if count["ask"]:
        report["reason"] = reason
        return "hold", reason
    if set(count) <= {"leave_out"}:
        return "skip", reason
    if report["target_page"]:
        report["band"] = "overlap"
    return ("append" if report["target_page"] else "create"), reason


def _evidence(f: dict) -> str:
    says = f' Source: "{f["quote"]}" {f["source_url"]}' if f["source_url"] else " No official source settles it."
    wiki_side = f' The wiki says: "{f["wiki_quote"]}" ({f["wiki"]}).' if f["wiki_quote"] else ""
    return f'[{f["action"]}] The post says: "{f["claim"]}" ({f["post"]}).{wiki_side}{says}'


def labeled(claims: list[str], facts: list[dict]) -> list[str]:
    """Each claim with its source link, or a label that says how far to trust it."""
    by_claim = {f["claim"]: f for f in facts}
    return [c + _label(by_claim[c]) if c in by_claim else c for c in claims]


def _label(f: dict) -> str:
    if f["action"] == "save_as_view":
        return " *(author's view)*"
    if f["action"] in ("save", "correct_wiki"):
        return f" ([source]({f['source_url']}))"
    if f["action"] == "save_partly":
        true = sum(p["verdict"] == "supported" for p in f["parts"])
        return f" *({true} of {len(f['parts'])} facts confirmed: [source]({f['source_url']}))*"
    if f["action"] == "save_both":
        return f" ([source]({f['source_url']}){', ' + f['version'] if f['version'] else ''})"
    return " *(unverified)*"


def correct_page(path: Path, facts: list[dict]) -> None:
    """Apply the corrections, and keep each old text with its evidence under Corrections."""
    page, today = path.read_text(encoding="utf-8"), datetime.now().date().isoformat()
    rows = []
    for f in facts:
        page = fact_check.apply_edits(page, f["edits"])
        rows.append(f'- {today}: the page said "{f["wiki_quote"]}". The [official source]({f["source_url"]}) says "{f["quote"]}".')
    head = "\n## Corrections\n"
    if head not in page:
        page = page.rstrip() + "\n" + head
    wiki.wiki_writer._atomic_write(path, page.rstrip() + "\n" + "\n".join(rows) + "\n")


def image_note(result: dict) -> str:
    n = result.get("images", 0)
    return f" Read {n} image{'s' if n != 1 else ''}." if n else ""


# ── saving ───────────────────────────────────────────────────────────────────

def _vault() -> Path:
    return Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))


def _ledger_file() -> Path:
    return _vault() / "_wiki" / "meta" / "saved_posts.jsonl"


def read_ledger() -> dict[str, dict]:
    """The last row of each post id."""
    if not _ledger_file().exists():
        return {}
    rows = [json.loads(line) for line in _ledger_file().read_text(encoding="utf-8").splitlines() if line.strip()]
    return {row["id"]: row for row in rows}


def _thread_fields(result: dict) -> dict:
    return {"thread": result.get("thread", []), "clip_seconds": result.get("clip_seconds", 0),
            "clip_watched": result.get("clip_watched", 0)}


def _record(row: dict) -> None:
    with open(_ledger_file(), "a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": datetime.now().isoformat(), **row}, ensure_ascii=False) + "\n")


def related_pages(item: dict) -> list[str]:
    """The suggested pages that exist and share a subject with this post. The model leaves the date out of a dated name."""
    pages = {name: p["name"] for p in vault_reader.list_concept_pages() for name in (page_match._DATED.sub("", p["name"]), p["name"])}
    about = capture_compare._tokens(" ".join([item["title"], *item["summary"], *item.get("key_concepts", [])]))
    own = (item.get("conflict_report") or {}).get("target_page")
    found = [pages[s] for s in item.get("suggested_wikilinks", []) if s in pages and pages[s] != own]
    return [p for p in found if len(words := set(page_match._DATED.sub("", p).split("-")) - SMALL_WORDS) and len(words & about) >= min(2, len(words))]


def save_post(result: dict) -> dict:
    """Write one create or append. Returns the ledger row."""
    item, report = dict(result["item"]), result["item"]["conflict_report"]
    facts, archive = item.get("facts", []), ""
    if result["action"] == "append":
        return _record_save(result, *_append(item, report, facts))
    item.update(summary=labeled(item["summary"], facts), suggested_wikilinks=related_pages(item))
    if capture_compare.find_page_path(item["suggested_page"]):   # the matcher said this page is about something else
        item["suggested_page"] = wiki.wiki_writer._free_slug(item["suggested_page"])
    return _record_save(result, wiki.wiki_writer.write_approved(item), archive)


def _append(item: dict, report: dict, facts: list[dict]) -> tuple[str, str]:
    """Correct the page, then add the new claims. Returns (page file, archive file)."""
    target = report["target_page"]
    path = capture_compare.find_page_path(target)
    archived = wiki.wiki_writer._archive_page(path, _vault())
    new = [c["claim"] for c in report["claims"] if c["verdict"] == "new"]
    written = str(path.relative_to(_vault()))
    try:
        corrections = [f for f in facts if f["action"] == "correct_wiki"]
        if corrections:
            correct_page(path, corrections)
        if new:
            written = wiki.wiki_writer.write_approved({**item, "summary": labeled(new, facts), "suggested_wikilinks": related_pages(item), "resolution": "append", "suggested_page": target})
    except Exception:
        path.write_bytes(archived.read_bytes())   # never leave a page half changed
        raise
    return written, str(archived.relative_to(_vault()))


def _record_save(result: dict, written: str, archive: str) -> dict:
    slug = Path(written).stem
    memory_store.index_page(slug)
    row = {"id": result["url"].rsplit("/", 1)[-1], "url": result["url"], "action": result["action"], "title": result["title"],
           "page": slug, "file": written, "archive": archive, "hash": capture_compare.page_hash(slug), "reason": result["reason"],
           **_thread_fields(result)}
    _record(row)
    return row


def undo(post_id: str) -> str:
    """Put a page back as it was before one save."""
    row = read_ledger().get(post_id)
    if not row or row["action"] not in ("create", "append"):
        return "Nothing to undo for this post."
    page = _vault() / row["file"]
    if capture_compare.page_hash(row["page"]) != row["hash"]:
        return f"'{row['page']}' changed after this save, so undo would lose later edits. Edit the page by hand."
    if row["action"] == "append":
        page.write_bytes((_vault() / row["archive"]).read_bytes())
        memory_store.index_page(row["page"])
    else:
        wiki.wiki_writer._archive_page(page, _vault())
        page.unlink()
        memory_store.remove_page(row["page"])
    source = saved_source(row["url"])
    if source:
        (_vault() / "_wiki" / "sources" / f"{source}.md").unlink()
    _record({**row, "action": "undone"})   # stays in the ledger, so the post is not added again
    return f"Undone: {row['title']} ({row['page']})"


def _refresh(result: dict) -> None:
    """Compare again if the target page changed after the post was judged."""
    report = result["item"]["conflict_report"]
    target = report["target_page"]
    if target and capture_compare.page_hash(target) != report["target_hash"]:
        if any(f["wiki_quote"] for f in result["item"].get("facts", [])):   # the evidence was about the old page text
            report["reason"] = "The page changed after the fact check. " + result["reason"]
            result.update(action="hold", reason=report["reason"])
            return
        report = capture_compare.build_report(result["item"], pick=lambda _: (target, report["match_score"]))
        result["item"]["conflict_report"] = report
        result.update(action=decide("ingest", report["band"]), reason=report["reason"])


def _queue_for_review(result: dict) -> None:
    """A conflict waits in the normal review queue."""
    item = result["item"]
    queue_manager.enqueue({**item, "summary": labeled(item["summary"], item.get("facts", [])), "id": str(uuid.uuid4()), "source_type": "tweet",
                           "queued_at": datetime.now().isoformat()})


def save_all(results: list[dict]) -> None:
    """Save the oldest bookmark first. Skips are recorded, so a post is judged once.

    A conflict goes to the review queue. A failed or waiting post is not recorded, so it is tried again.
    """
    for r in reversed(results):
        try:
            if r["action"] in ("create", "append", "hold"):
                other = handled_with(r["url"].rsplit("/", 1)[-1], r.get("thread", []))   # two posts of one thread in the same night
                if other:
                    r.update(action="skip", reason=f"Post {other} of the same thread was already handled.")
                else:
                    _refresh(r)
            if r["action"] in ("create", "append"):
                r["page"] = save_post(r)["page"]
            elif r["action"] == "hold":
                _queue_for_review(r)
        except Exception as e:
            r.update(action="failed", reason=f"{type(e).__name__}: {e}"[:200])
        if r["action"] in ("skip", "hold"):
            _record({"id": r["url"].rsplit("/", 1)[-1], "url": r["url"], "action": r["action"], "title": r["title"], "reason": r["reason"],
                     **_thread_fields(r)})


# ── command line ─────────────────────────────────────────────────────────────

def main() -> int:
    ap = argparse.ArgumentParser(description="Add your useful X bookmarks to the wiki.")
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--save", action="store_true", help="add the useful bookmarks that were not judged before")
    mode.add_argument("--undo", metavar="POST_ID", help="reverse one save")
    mode.add_argument("--dry-run", action="store_true", help="show the actions, save nothing")
    mode.add_argument("--x-login", action="store_true", help="sign in to X once and store the token in .env")
    ap.add_argument("--limit", type=int, default=15)
    args = ap.parse_args()
    try:
        if args.x_login:
            x_login()
            return 0
        if args.undo:
            print(undo(args.undo))
            return 0
        urls = fetch_bookmarks(args.limit)
    except XError as e:
        print(e, file=sys.stderr)
        return 1
    if args.save:
        done = read_ledger()
        urls = [u for u in urls if u.rsplit("/", 1)[-1] not in done]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(review_post, urls))
    if args.save:
        save_all(results)
    for r in results:
        print(f"{r['action'].upper():<7} {r['title'] or r['url']}\n        page: {r['page'] or '-'}\n        why:  {r['reason']}{image_note(r)}\n        {r['url']}\n")
    print("Total:", dict(Counter(r["action"] for r in results)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
