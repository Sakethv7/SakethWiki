import pytest

import capture_compare
import memory_store
import page_match

CLIP = {"title": "Agents need a runtime", "summary": ["A harness runs the loop."], "suggested_page": "new-name"}


@pytest.fixture
def two_pages(isolated_vault):
    cs = isolated_vault / "_wiki" / "cs"
    cs.mkdir()
    for slug, text in (("agent-runtime", "The harness runs the agent loop."), ("tcp", "TCP resends lost packets.")):
        (cs / f"{slug}.md").write_text(f"---\ntitle: {slug}\n---\n# {slug}\n\n{text}\n", encoding="utf-8")
    memory_store.initialize()
    memory_store.sync_index()


def _answer(monkeypatch, text):
    seen = {}
    monkeypatch.setattr(page_match.llm_client, "complete",
                        lambda **kw: seen.update(prompt=kw["messages"][0]["content"]) or text)
    return seen


def test_picks_the_page_the_model_chose(two_pages, monkeypatch):
    seen = _answer(monkeypatch, '```json\n{"page": 1, "relation": "part"}\n```\nIt is about the runtime.')
    slug, overlap = page_match.pick_page(CLIP)
    assert slug == "agent-runtime" and overlap > 0
    assert "The harness runs the agent loop." in seen["prompt"]


@pytest.mark.parametrize("answer", ['{"page": 0, "relation": "none"}', '{"page": 99, "relation": "same"}', '{"page": 1, "relation": "neighbor"}'])
def test_no_fit_a_neighbor_or_a_bad_number_means_no_page(two_pages, monkeypatch, answer):
    _answer(monkeypatch, answer)
    assert page_match.pick_page(CLIP) == (None, 0.0)


def test_empty_wiki_makes_no_model_call(isolated_vault, monkeypatch):
    memory_store.initialize()
    monkeypatch.setattr(page_match.llm_client, "complete", lambda **kw: pytest.fail("no call expected"))
    assert page_match.pick_page(CLIP) == (None, 0.0)


def test_a_failed_match_is_held_not_created(two_pages, monkeypatch):
    def down(**kw):
        raise RuntimeError("model down")
    monkeypatch.setattr(page_match.llm_client, "complete", down)
    assert capture_compare.build_report(CLIP, pick=page_match.pick_page)["band"] == "unknown"


def test_dated_records_are_not_offered(isolated_vault):
    cs = isolated_vault / "_wiki" / "cs"
    cs.mkdir()
    for slug in ("2026-05-25-agent-runtime-lecture", "agent-runtime"):
        (cs / f"{slug}.md").write_text(f"---\ntitle: {slug}\n---\n# x\n\nThe harness runs the agent loop.\n", encoding="utf-8")
    memory_store.initialize()
    memory_store.sync_index()
    assert [p["slug"] for p in page_match.candidates(CLIP)] == ["agent-runtime"]


def test_two_different_answers_mean_no_page(two_pages, monkeypatch):
    answers = iter(['{"page": 1, "relation": "part"}', '{"page": 0, "relation": "none"}'])
    monkeypatch.setattr(page_match.llm_client, "complete", lambda **kw: next(answers))
    assert page_match.pick_page(CLIP) == (None, 0.0)
