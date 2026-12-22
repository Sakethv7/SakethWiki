import json

import pytest
from cryptography.fernet import Fernet, InvalidToken

import cloud_sync
import nightly
import saved_posts

URL = "https://x.com/i/status/{}"


@pytest.fixture
def cloud(monkeypatch):
    """The release, as a dict of asset name to bytes."""
    assets = {}
    monkeypatch.setenv(cloud_sync.KEY_NAME, Fernet.generate_key().decode())
    monkeypatch.setattr(cloud_sync, "download", assets.get)
    monkeypatch.setattr(cloud_sync, "upload", assets.__setitem__)
    return assets


@pytest.fixture(autouse=True)
def notes(monkeypatch):
    shown = []
    monkeypatch.setattr(nightly, "_notify", shown.append)
    return shown


def _result(n, action="skip"):
    item = {"title": f"t{n}", "summary": ["c"], "suggested_page": f"page-{n}", "tags": [],
            "url": URL.format(n), "conflict_report": {"band": "distinct", "target_page": None, "claims": []}}
    return {"url": URL.format(n), "action": action, "title": f"t{n}", "page": "", "reason": "r", "item": item}


def _send_wiki(cloud, files):
    cloud[cloud_sync.TO_CLOUD] = cloud_sync.encrypt(files)


def _waiting(cloud):
    return [r["url"].rsplit("/", 1)[-1] for r in cloud_sync.decrypt(cloud[cloud_sync.FROM_CLOUD])["results"]]


def test_files_are_unreadable_without_the_key(cloud, monkeypatch):
    blob = cloud_sync.encrypt({"a": "secret text"})
    assert b"secret" not in blob and cloud_sync.decrypt(blob) == {"a": "secret text"}
    monkeypatch.setenv(cloud_sync.KEY_NAME, Fernet.generate_key().decode())
    with pytest.raises(InvalidToken):
        cloud_sync.decrypt(blob)


def test_unpack_stays_inside_the_vault(tmp_path):
    with pytest.raises(ValueError):
        cloud_sync.unpack_wiki({"../outside.md": "x"}, tmp_path / "v")
    assert not (tmp_path / "outside.md").exists()


def test_job_judges_only_new_posts_and_keeps_results_the_mac_has_not_added(cloud, monkeypatch):
    _send_wiki(cloud, {"_wiki/meta/saved_posts.jsonl": json.dumps({"id": "1", "action": "skip"}) + "\n"})
    cloud[cloud_sync.FROM_CLOUD] = cloud_sync.encrypt({"ran_at": "x", "error": "", "results": [_result(1), _result(2)]})
    judged = []

    def review(url):
        judged.append(url)
        return _result(url.rsplit("/", 1)[-1], {"4": "failed", "5": "waiting"}.get(url[-1], "skip"))
    monkeypatch.setattr(saved_posts, "fetch_bookmarks", lambda limit: [URL.format(n) for n in (5, 4, 3, 2, 1)])
    monkeypatch.setattr(saved_posts, "review_post", review)
    counts = nightly.run_cloud()
    assert sorted(judged) == [URL.format(3), URL.format(4), URL.format(5)]
    assert _waiting(cloud) == ["3", "2"]   # 1 is applied, 4 failed and is tried again
    assert counts["new"] == {"failed": 1, "skip": 1, "waiting": 1} and counts["waiting_for_searches"] == 1


def test_x_error_reaches_the_mac_and_fails_the_job(cloud, notes, monkeypatch, capsys):
    _send_wiki(cloud, {})

    def refuse(limit):
        raise saved_posts.XError("Your X API credit is used up")
    monkeypatch.setattr(saved_posts, "fetch_bookmarks", refuse)
    assert nightly.cloud_main() == 1
    assert "credit" not in capsys.readouterr().out
    nightly.run_apply()
    nightly.run_apply()
    assert notes == ["Your X API credit is used up"]   # once a day, not every hour


def test_the_public_log_never_shows_an_error_message(cloud, monkeypatch, capsys):
    def leak():
        print("private title")
        raise RuntimeError("private wiki text")
    monkeypatch.setattr(nightly, "run_cloud", leak)
    assert nightly.cloud_main() == 1
    out = capsys.readouterr()
    assert out.out == "Night job failed: RuntimeError\n" and out.err == ""


def test_apply_adds_once_and_sends_the_wiki_only_when_it_changed(cloud, isolated_vault):
    saved_posts.memory_store.initialize()
    now = nightly.datetime.now(nightly.timezone.utc).isoformat()
    cloud[cloud_sync.FROM_CLOUD] = cloud_sync.encrypt({"ran_at": now, "error": "", "results": [_result(6), _result(5, "create")]})
    assert len(nightly.run_apply()) == 2
    assert (isolated_vault / "_wiki" / "cs" / "page-5.md").exists()
    sent = cloud.pop(cloud_sync.TO_CLOUD)
    assert "_wiki/cs/page-5.md" in cloud_sync.decrypt(sent)
    assert nightly.run_apply() == [] and cloud_sync.TO_CLOUD not in cloud


def test_old_results_raise_a_warning(cloud, notes):
    cloud[cloud_sync.FROM_CLOUD] = cloud_sync.encrypt({"ran_at": "2026-01-01T00:00:00+00:00", "error": "", "results": []})
    nightly.run_apply()
    assert "not run for 3 days" in notes[0]


def test_a_search_failure_reaches_the_mac_and_fails_the_job(cloud, notes, monkeypatch):
    _send_wiki(cloud, {})
    monkeypatch.setattr(saved_posts, "fetch_bookmarks", lambda limit: [URL.format(1)])
    monkeypatch.setattr(saved_posts, "review_post", lambda url: {**_result(1, "failed"), "reason": "SearchError: Tavily returned 432"})
    assert nightly.cloud_main() == 1
    assert _waiting(cloud) == []   # not judged, so it is tried again
    nightly.run_apply()
    assert notes == ["SearchError: Tavily returned 432"]
