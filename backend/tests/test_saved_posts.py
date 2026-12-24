import pytest
from fastapi import HTTPException

import saved_posts


def _post(post_id, text, author="me"):
    return {"id": str(post_id), "text": text, "author": {"id": author, "screen_name": author}}


@pytest.mark.parametrize("verdict,band,action", [
    ("reject", "distinct", "skip"),
    ("source_only", "distinct", "skip"),
    ("source_only", "conflict", "skip"),
    ("ingest", "duplicate", "skip"),
    ("ingest", "distinct", "create"),
    ("ingest", "overlap", "append"),
    ("ingest", "conflict", "hold"),
    ("ingest", "unknown", "hold"),
])
def test_decide_follows_the_adr_table(verdict, band, action):
    assert saved_posts.decide(verdict, band) == action


def test_signature_matches_the_example_x_published():
    params = {
        "status": "Hello Ladies + Gentlemen, a signed OAuth request!", "include_entities": "true",
        "oauth_consumer_key": "xvz1evFS4wEEPTGEFPHBog",
        "oauth_nonce": "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
        "oauth_signature_method": "HMAC-SHA1", "oauth_timestamp": "1318622958",
        "oauth_token": "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb", "oauth_version": "1.0",
    }
    got = saved_posts.sign("POST", "https://api.twitter.com/1.1/statuses/update.json", params,
                           "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw", "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE")
    assert got == "hCtSmYh+iHYCEqBWrE7C7hYmtUk="


def test_bookmarks_follow_pages_and_stop_at_the_limit(monkeypatch):
    calls = []

    def fake_get(path, params):
        calls.append(params)
        if path == "/users/me":
            return {"data": {"id": "7"}}
        start = 100 if params.get("pagination_token") else 0
        n = int(params["max_results"])
        return {"data": [{"id": str(start + i)} for i in range(n)], "meta": {"next_token": "more"}}

    monkeypatch.setattr(saved_posts, "_x_get", fake_get)
    urls = saved_posts.fetch_bookmarks(120)
    assert len(urls) == 120
    assert urls[0] == "https://x.com/i/status/0"
    assert [c.get("max_results") for c in calls[1:]] == ["100", "20"]


def test_missing_keys_are_named(monkeypatch):
    for k in saved_posts.X_KEYS:
        monkeypatch.setenv(k, "set")
    monkeypatch.setenv("X_ACCESS_TOKEN", "")
    with pytest.raises(saved_posts.XError, match="X_ACCESS_TOKEN"):
        saved_posts.fetch_bookmarks(1)


def test_only_a_short_post_follows_its_link():
    head = "Tweet by @a (A)\nPosted: today\nURL: u\n\n"
    links = "\n\nReferenced links:\n- https://blog.example.com/post"
    assert saved_posts.linked_article(head + "Great read" + links) == "https://blog.example.com/post"
    assert saved_posts.linked_article(head + "x" * 500 + links) is None
    assert saved_posts.linked_article(head + "No link here") is None


def test_one_bad_post_reports_and_does_not_raise(monkeypatch):
    def gone(url):
        raise HTTPException(404, "Tweet not found or private")
    monkeypatch.setattr(saved_posts, "read_thread", gone)
    assert saved_posts.review_post("https://x.com/i/status/1")["action"] == "failed"


def test_extractor_rejection_is_a_skip(monkeypatch):
    def reject(*a, **k):
        raise HTTPException(400, "Content rejected: hype")
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_post(1, "text")])
    monkeypatch.setattr(saved_posts.wiki, "_extract_with_sonnet", reject)
    r = saved_posts.review_post("https://x.com/i/status/1")
    assert (r["action"], r["reason"]) == ("skip", "Content rejected: hype")


def test_a_saved_post_is_found_by_id_in_any_link_form(isolated_vault):
    sources = isolated_vault / "_wiki" / "sources"
    sources.mkdir()
    (sources / "2026-04-14-motus.md").write_text("url: https://twitter.com/someone/status/2044", encoding="utf-8")
    assert saved_posts.saved_source("https://x.com/i/status/2044") == "2026-04-14-motus"
    assert saved_posts.saved_source("https://x.com/i/status/204") is None
    assert saved_posts.review_post("https://x.com/i/status/2044")["action"] == "skip"


def test_env_update_changes_only_the_named_lines(tmp_path):
    env = tmp_path / ".env"
    env.write_text("# keys\nX_API_KEY=keep\nX_ACCESS_TOKEN=old\nVAULT_PATH=/v\n", encoding="utf-8")
    saved_posts.set_env_values(env, {"X_ACCESS_TOKEN": "7-new", "X_ACCESS_TOKEN_SECRET": "s"})
    assert env.read_text() == "# keys\nX_API_KEY=keep\nX_ACCESS_TOKEN=7-new\nVAULT_PATH=/v\nX_ACCESS_TOKEN_SECRET=s\n"


def test_login_trades_the_pin_for_a_token_and_never_prints_it(monkeypatch, tmp_path, capsys):
    env = tmp_path / ".env"
    env.write_text("X_ACCESS_TOKEN=old\nX_ACCESS_TOKEN_SECRET=old\n", encoding="utf-8")
    for k in saved_posts.X_KEYS:
        monkeypatch.setenv(k, "set")
    seen = []

    def fake(method, url, params, token_secret="", **oauth):
        seen.append((url.rsplit("/", 1)[1], token_secret, oauth.get("oauth_verifier")))
        body = ("oauth_token=req&oauth_token_secret=reqsecret" if url.endswith("request_token")
                else "oauth_token=7-abc&oauth_token_secret=topsecret&screen_name=me")
        return saved_posts.httpx.Response(200, text=body)

    monkeypatch.setattr(saved_posts, "ENV_FILE", env)
    monkeypatch.setattr(saved_posts, "_signed_request", fake)
    monkeypatch.setattr(saved_posts.webbrowser, "open", lambda link: True)
    monkeypatch.setattr("builtins.input", lambda prompt: " 1234567 ")
    saved_posts.x_login()
    assert seen == [("request_token", "", None), ("access_token", "reqsecret", "1234567")]
    assert env.read_text() == "X_ACCESS_TOKEN=7-abc\nX_ACCESS_TOKEN_SECRET=topsecret\n"
    out = capsys.readouterr().out
    assert "topsecret" not in out and "7-abc" not in out


def test_no_credit_has_its_own_message(monkeypatch):
    for k in saved_posts.X_KEYS:
        monkeypatch.setenv(k, "set")
    monkeypatch.setattr(saved_posts, "_signed_request", lambda *a, **k: saved_posts.httpx.Response(402, text="{}"))
    with pytest.raises(saved_posts.XError, match="credit"):
        saved_posts.fetch_bookmarks(1)


def _photo(n):
    return {"url": f"https://pbs.twimg.com/media/{n}.jpg?name=orig"}


def test_images_come_from_the_post_and_its_quote_and_a_bad_one_is_skipped(monkeypatch):
    tweet = {"media": {"photos": [_photo("a"), _photo("broken"), {"url": "https://evil.example/x.jpg"}]},
             "quote": {"media": {"photos": [_photo("q")]}}}
    asked = []

    def get(url, params, timeout):
        asked.append(url)
        req = saved_posts.httpx.Request("GET", url)
        return saved_posts.httpx.Response(500 if "broken" in url else 200, content=b"img",
                                          headers={"content-type": "image/jpeg"}, request=req)

    monkeypatch.setattr(saved_posts.httpx, "get", get)
    images = saved_posts.post_images([tweet])
    assert [i["mediaType"] for i in images] == ["image/jpeg", "image/jpeg"]
    assert not any("evil" in u for u in asked)


def test_a_long_post_has_its_images_read_too(monkeypatch):
    monkeypatch.setattr(saved_posts, "check_facts", lambda *a: ("create", "checked"))   # no paid calls in tests
    got = {}

    def extract(text, images, url, pages, bullet_rule_override, content_budget_override):
        got.update(images=images, rule=bullet_rule_override, budget=content_budget_override)
        return {"title": "t", "source_verdict": "ingest", "summary": ["c"] * 16, "suggested_page": "p"}

    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_post(1, "x" * 42_000)])
    monkeypatch.setattr(saved_posts, "post_images", lambda posts: [{"data": "", "mediaType": "image/jpeg"}])
    monkeypatch.setattr(saved_posts.wiki, "_extract_with_sonnet", extract)
    monkeypatch.setattr(saved_posts, "stated_claims", lambda claims, text, images: claims)
    monkeypatch.setattr(saved_posts.page_match, "pick_page", lambda item: (None, 0.0))
    result = saved_posts.review_post("https://x.com/i/status/1")
    assert got["images"] and "from 1 to 15" in got["rule"] and got["budget"] == saved_posts.SOURCE_CHARS
    assert len(result["item"]["summary"]) == 15
    assert result["action"] == "create" and "Read the first 40,000 of" in result["reason"]


# ── threads and clips ────────────────────────────────────────────────────────

def _thread_answer(monkeypatch, status, thread, code=200):
    def get(url, headers, timeout):
        return saved_posts.httpx.Response(code, json={"status": status, "thread": thread}, request=saved_posts.httpx.Request("GET", url))
    monkeypatch.setattr(saved_posts.httpx, "get", get)


def test_a_thread_holds_only_the_posts_of_its_author_in_order(monkeypatch):
    _thread_answer(monkeypatch, _post(5, "b"), [_post(5, "b"), _post(4, "a"), _post(6, "reply", author="other")])
    posts = saved_posts.read_thread("https://x.com/i/status/5")
    assert [p["id"] for p in posts] == ["4", "5"]
    text = saved_posts.thread_text(posts)
    assert text.index("\na") < text.index("\nb")


@pytest.mark.parametrize("code,expected", [(200, "The full text."), (404, "Look at this")])
def test_a_quoted_article_is_read_in_full(monkeypatch, code, expected):
    quote = {"url": "https://x.com/a/status/7", "text": "", "article": {"title": "How", "content": {"blocks": []}}}
    full = {**_post(7, ""), "article": {"title": "How", "content": {"blocks": [{"text": "The full text."}]}}}

    def get(url, headers, timeout):
        old = url.endswith("/7")
        return saved_posts.httpx.Response(code if old else 200, json={"status": full if old else {**_post(5, "Look at this"), "quote": quote}},
                                          request=saved_posts.httpx.Request("GET", url))
    monkeypatch.setattr(saved_posts.httpx, "get", get)
    assert expected in saved_posts.thread_text(saved_posts.read_thread("https://x.com/i/status/5"))


def test_a_thread_that_does_not_load_fails_the_post(monkeypatch):
    _thread_answer(monkeypatch, _post(5, "b"), [], code=500)
    assert saved_posts.review_post("https://x.com/i/status/5")["action"] == "failed"


def test_a_second_post_of_a_handled_thread_is_skipped(isolated_vault, monkeypatch):
    saved_posts._ledger_file().parent.mkdir(parents=True, exist_ok=True)
    saved_posts._record({"id": "4", "action": "create", "thread": ["4", "5"]})
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_post(4, "a"), _post(5, "b")])
    monkeypatch.setattr(saved_posts, "_judge", lambda *a: pytest.fail("must not be judged"))
    r = saved_posts.review_post("https://x.com/i/status/5")
    assert r["action"] == "skip" and "same thread" in r["reason"]
    assert saved_posts.handled_with("4", ["4", "5"]) is None   # its own row does not count


def test_two_posts_of_one_thread_in_the_same_night_are_saved_once(vault):
    first, second = _result("create"), {**_result("create"), "url": "https://x.com/i/status/43"}
    first["thread"] = second["thread"] = ["42", "43"]
    saved_posts.save_all([second, first])
    assert (first["action"], second["action"]) == ("create", "skip")


def _clip(seconds, name="a", bitrate=2_176_000, host="video.twimg.com"):
    return {"duration": seconds, "formats": [{"container": "mp4", "bitrate": bitrate, "url": f"https://{host}/{name}.mp4"}]}


def _with_clips(*clips):
    return {**_post(42, "a"), "media": {"videos": list(clips)}}


@pytest.fixture
def reader(monkeypatch):
    """A clip reader that needs no network, no model and no video. Records (url, frame limit)."""
    calls = []
    monkeypatch.setattr(saved_posts, "download_clip", lambda url, path: calls.append([url]) or True)

    def read(path, frames):
        calls[-1].append(frames)
        return {"language": "en", "transcript": [{"at": 75, "text": "Cache the keys."}], "frames": ["AA"] * 2}
    monkeypatch.setattr(saved_posts, "read_clip", read)
    return calls


def test_a_long_clip_is_named_in_the_reason_the_ledger_and_the_source_record(vault, monkeypatch, reader):
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_with_clips(_clip(600.6))])
    monkeypatch.setattr(saved_posts, "_judge", lambda *a: _result("create"))
    r = saved_posts.review_post(URL)
    saved_posts.save_all([r])
    row = saved_posts.read_ledger()["42"]
    assert not reader and "601 s of video were not watched." in r["reason"]
    assert (row["clip_seconds"], row["clip_watched"]) == (601, 0)
    assert "**Not watched:** 601 s of video" in next((vault / "sources").glob("*.md")).read_text(encoding="utf-8")


def test_a_short_clip_reaches_the_extractor_and_its_transcript_is_kept(vault, monkeypatch, reader):
    got = {}

    def extract(text, images, url):
        got.update(text=text, images=images)
        return {**_result("create")["item"], "source_verdict": "ingest"}
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_with_clips(_clip(600))])
    monkeypatch.setattr(saved_posts, "post_images", lambda posts: [{"data": "photo", "mediaType": "image/png"}])
    monkeypatch.setattr(saved_posts, "extract_useful", extract)
    monkeypatch.setattr(saved_posts, "stated_claims", lambda claims, text, images: claims)
    monkeypatch.setattr(saved_posts, "check_facts", lambda *a: ("create", "checked"))
    monkeypatch.setattr(saved_posts.page_match, "pick_page", lambda item: (None, 0.0))
    r = saved_posts.review_post(URL)
    saved_posts.save_all([r])
    assert "[1:15] Cache the keys." in got["text"] and "can mishear names" in got["text"]
    assert [i["data"] for i in got["images"]] == ["photo", "AA", "AA"]
    assert r["images"] == 1 and "not watched" not in r["reason"]
    assert saved_posts.read_ledger()["42"]["clip_watched"] == 600
    assert "The last 2 attached images are frames" in got["text"]
    record = next((vault / "sources").glob("*.md")).read_text(encoding="utf-8")
    assert "[1:15] Cache the keys." in record and "attached images" not in record


def test_clips_share_the_time_and_the_frames_of_one_post(reader):
    post = {**_with_clips(_clip(400, "a"), _clip(300, "b")), "quote": {"media": {"videos": [_clip(60, "c")]}}}
    text, frames, missed = saved_posts.clip_material([post])
    assert [(u[-5:], n) for u, n in reader] == [("a.mp4", 6), ("c.mp4", 6)]
    assert missed == 300 and len(frames) == 4


def test_only_the_720p_file_from_the_video_server_is_used():
    formats = [f for rate, host in ((832_000, "video.twimg.com"), (2_176_000, "video.twimg.com"), (10_368_000, "video.twimg.com"),
                                    (2_000_000, "evil.example")) for f in _clip(9, str(rate), rate, host)["formats"]]
    assert saved_posts.clip_url({"formats": formats}) == "https://video.twimg.com/2176000.mp4"
    assert saved_posts.clip_url(_clip(9, host="video.twimg.com.evil.example")) is None


def test_a_clip_that_does_not_download_fails_the_post(monkeypatch):
    def down(*a, **k):
        raise saved_posts.httpx.ConnectError("no DNS")
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_with_clips(_clip(10))])
    monkeypatch.setattr(saved_posts.httpx, "stream", down)
    assert saved_posts.review_post(URL)["action"] == "failed"


def test_a_clip_over_the_size_limit_is_not_read(monkeypatch, tmp_path):
    client = saved_posts.httpx.Client(transport=saved_posts.httpx.MockTransport(lambda req: saved_posts.httpx.Response(200, content=b"x" * 50)))
    monkeypatch.setattr(saved_posts.httpx, "stream", client.stream)
    assert saved_posts.download_clip("https://video.twimg.com/a.mp4", tmp_path / "a")
    monkeypatch.setattr(saved_posts, "MAX_CLIP_BYTES", 49)
    assert not saved_posts.download_clip("https://video.twimg.com/a.mp4", tmp_path / "a")


@pytest.mark.parametrize("script,expected", [
    ("import os, json; print(json.dumps(sorted(k for k in os.environ if 'KEY' in k)))", []),   # it gets no keys
    ("print('null')", None),                                 # not a video
    ("import os; os.kill(os.getpid(), 9)", None),            # the file crashed it
    ("import time; time.sleep(9)", None),                    # too slow
])
def test_the_helper_gets_no_keys_and_a_bad_file_is_not_fatal(monkeypatch, tmp_path, script, expected):
    (tmp_path / "clips.py").write_text(script)
    monkeypatch.setattr(saved_posts, "__file__", str(tmp_path / "saved_posts.py"))
    monkeypatch.setattr(saved_posts, "CLIP_TIMEOUT", 1.5)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "secret")
    assert saved_posts.read_clip(tmp_path / "v.mp4", 12) == expected


def test_missing_clip_packages_raise_so_the_post_is_tried_again(monkeypatch, tmp_path):
    (tmp_path / "clips.py").write_text("import not_installed")
    monkeypatch.setattr(saved_posts, "__file__", str(tmp_path / "saved_posts.py"))
    with pytest.raises(RuntimeError, match="not_installed"):
        saved_posts.read_clip(tmp_path / "v.mp4", 12)


# ── the decision ─────────────────────────────────────────────────────────────

def _reads(monkeypatch, *verdicts):
    """The extractor gives these verdicts in order. Returns the list of reads still unused."""
    left = list(verdicts)

    def extract(*a, **k):
        v = left.pop(0)
        if v == "reject":
            raise HTTPException(400, "Content rejected: hype")
        return {"title": "t", "source_verdict": v}
    monkeypatch.setattr(saved_posts.wiki, "_extract_with_sonnet", extract)
    return left


@pytest.mark.parametrize("verdicts,kept,unused", [
    (["ingest", "reject"], True, 1),
    (["source_only", "reject", "ingest"], True, 0),
    (["source_only", "source_only", "source_only"], False, 0),
])
def test_one_useful_read_keeps_a_bookmark(monkeypatch, verdicts, kept, unused):
    left = _reads(monkeypatch, *verdicts)
    item = saved_posts.extract_useful("text", [], "u")
    assert (item["source_verdict"] == "ingest") is kept and len(left) == unused


def test_two_rejections_end_it(monkeypatch):
    left = _reads(monkeypatch, "reject", "reject", "ingest")
    with pytest.raises(HTTPException):
        saved_posts.extract_useful("text", [], "u")
    assert len(left) == 1


# ── saving and undo ──────────────────────────────────────────────────────────

URL = "https://x.com/i/status/42"
PAGE = "---\ntitle: \"P\"\nsources: []\nlast_updated: 2026-01-01\nentry_count: 1\n---\n\n# P\n\n> **Current understanding** 🔵\n> Old summary.\n> *— created*\n\n## [Old]() · 2026-01-01\n\n- Old claim.\n"


def _result(action, page="p", report=None):
    item = {"title": "New source", "summary": ["Known claim.", "Fresh claim."], "suggested_page": page, "tags": [], "url": URL,
            "conflict_report": report or {"band": "distinct", "target_page": None, "claims": []}}
    return {"url": URL, "action": action, "title": "New source", "page": page, "reason": "r", "item": item}


@pytest.fixture
def vault(isolated_vault, monkeypatch):
    for d in ("cs", "sources"):
        (isolated_vault / "_wiki" / d).mkdir()
    (isolated_vault / "_wiki" / "cs" / "p.md").write_text(PAGE, encoding="utf-8")
    saved_posts.memory_store.initialize()

    def down(**kw):
        raise RuntimeError("model down")
    monkeypatch.setattr(saved_posts.wiki.wiki_writer.llm_client, "complete", down)
    return isolated_vault / "_wiki"


def _overlap():
    return {"band": "overlap", "target_page": "p", "target_hash": saved_posts.capture_compare.page_hash("p"), "match_score": 1.0,
            "claims": [{"claim": "Known claim.", "verdict": "same"}, {"claim": "Fresh claim.", "verdict": "new"}]}


def test_append_adds_only_new_claims_and_undo_restores_the_page(vault):
    saved_posts.save_all([_result("append", report=_overlap())])
    text = (vault / "cs" / "p.md").read_text(encoding="utf-8")
    assert "Fresh claim." in text and "Known claim." not in text and "Old claim." in text
    assert "> Old summary." in text   # the summary update failed, so the old summary stays
    assert saved_posts.saved_source(URL)
    assert saved_posts.undo("42").startswith("Undone")
    assert (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE
    assert saved_posts.saved_source(URL) is None and "42" in saved_posts.read_ledger()


def test_create_never_touches_a_page_with_the_same_name(vault):
    saved_posts.save_all([_result("create")])
    assert (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE
    assert (vault / "cs" / "p-2.md").exists()
    saved_posts.undo("42")
    assert not (vault / "cs" / "p-2.md").exists()
    assert list((vault / "meta" / "replaced").glob("p-2-*.md"))


def test_undo_refuses_if_the_page_changed_later(vault):
    saved_posts.save_all([_result("append", report=_overlap())])
    page = vault / "cs" / "p.md"
    page.write_text(page.read_text(encoding="utf-8") + "my edit", encoding="utf-8")
    assert "changed after" in saved_posts.undo("42")
    assert "my edit" in page.read_text(encoding="utf-8")


def test_a_conflict_goes_to_the_review_queue_once(vault):
    saved_posts.save_all([_result("hold")])
    assert [i["url"] for i in saved_posts.queue_manager.get_all()] == [URL]
    assert saved_posts.read_ledger()["42"]["action"] == "hold"


def test_a_page_that_changed_since_the_judgment_is_compared_again(vault, monkeypatch):
    stale = {**_overlap(), "target_hash": "old"}
    monkeypatch.setattr(saved_posts.capture_compare, "build_report", lambda item, pick: {**_overlap(), "band": "conflict", "reason": "now conflicts"})
    saved_posts.save_all([_result("append", report=stale)])
    assert (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE
    assert saved_posts.read_ledger()["42"]["action"] == "hold"


def test_two_posts_for_one_page_in_the_same_night_are_both_saved(vault, monkeypatch):
    """Uses a real report, so the second comparison reads the field names that the first one wrote."""
    compare = saved_posts.capture_compare
    monkeypatch.setattr(compare, "_diff_claims", lambda claims, body: [{"claim": c, "verdict": "new", "page_quote": None} for c in claims])
    results = []
    for n in ("43", "42"):
        r = {**_result("append"), "url": f"https://x.com/i/status/{n}"}
        r["item"].update(url=r["url"], summary=[f"Claim {n}."])
        r["item"]["conflict_report"] = compare.build_report(r["item"], pick=lambda _: ("p", 1.0))
        results.append(r)
    saved_posts.save_all(results)
    assert [r["action"] for r in results] == ["append", "append"]
    text = (vault / "cs" / "p.md").read_text(encoding="utf-8")
    assert "Claim 42." in text and "Claim 43." in text


# ── bad input ────────────────────────────────────────────────────────────────

def test_an_image_post_whose_images_do_not_load_fails_and_is_not_judged(monkeypatch):
    def no_dns(url, params, timeout):
        raise saved_posts.httpx.ConnectError("no DNS")
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [{**_post(42, "short"), "media": {"photos": [_photo("a")]}}])
    monkeypatch.setattr(saved_posts.httpx, "get", no_dns)
    monkeypatch.setattr(saved_posts.wiki, "_extract_with_sonnet", lambda *a, **k: pytest.fail("must not be judged"))
    assert saved_posts.review_post(URL)["action"] == "failed"


def test_only_claims_from_the_post_are_kept(monkeypatch):
    monkeypatch.setattr(saved_posts.llm_client, "complete", lambda **kw: 'Here: {"stated": [2]}')
    assert saved_posts.stated_claims(["made up", "in the post"], "text", []) == ["in the post"]


def test_a_post_with_no_claims_of_its_own_is_skipped(monkeypatch):
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [_post(42, "What would you do?")])
    monkeypatch.setattr(saved_posts, "extract_useful", lambda *a: {"title": "t", "source_verdict": "ingest", "summary": ["made up"]})
    monkeypatch.setattr(saved_posts.llm_client, "complete", lambda **kw: '{"stated": []}')
    assert saved_posts.review_post(URL)["action"] == "skip"


def test_a_stub_summary_at_the_end_of_a_page_is_replaced():
    stub = "---\nentry_count: 0\nlast_updated: 2026-01-01\n---\n\n> **Current understanding** 🔵\n> Stub — no entries yet.\n> *Created from health check: x*\n"
    evolution = {"evolution_type": "extends", "evolution_reason": "r", "updated_understanding": "Real summary."}
    page = saved_posts.wiki.wiki_writer._evolve_page(stub, "## [New](u) · 2026-01-02\n\n- Claim.\n", {}, evolution)
    assert "Real summary." in page and "Stub" not in page and "- Claim." in page


def test_the_page_counts_its_labels_and_keeps_one_count_line():
    writer = saved_posts.wiki.wiki_writer
    evolution = {"evolution_type": "extends", "evolution_reason": "r", "updated_understanding": "New summary."}
    section = "## [New](u) · 2026-01-02\n\n- A. ([source](https://s))\n- B. *(unverified)*\n- C. *(author's view)*\n- D. *(2 of 3 facts confirmed: [source](https://s))*\n"
    page = writer._evolve_page(writer._evolve_page(PAGE, section, {}, evolution), section, {}, evolution)
    assert page.count("Claims on this page") == 1
    assert "2 with a source, 2 partly confirmed, 2 unverified, 2 author's views, 1 not checked." in page
    assert page.index("New summary.") < page.index("Claims on this page") < page.index("evolved")


def test_related_links_go_only_to_pages_that_exist_and_share_the_subject(vault):
    for name in ("2026-05-25-forms-of-agent-memory", "action-gating-for-agents", "rag"):
        (vault / "cs" / f"{name}.md").write_text(PAGE, encoding="utf-8")
    item = {"title": "RAG", "summary": ["Agent memory comes in forms.", "Effective action depends on the case."], "suggested_wikilinks":
            ["forms-of-agent-memory", "action-gating-for-agents", "no-such-page", "rag"]}
    assert saved_posts.related_pages(item) == ["2026-05-25-forms-of-agent-memory", "rag"]


def test_a_partly_confirmed_claim_says_how_much(vault):
    fact = {"claim": "c", "action": "save_partly", "source_url": "https://s", "parts": [{"verdict": "supported"}, {"verdict": "not_settled"}]}
    assert saved_posts.labeled(["c"], [fact]) == ["c *(1 of 2 facts confirmed: [source](https://s))*"]
