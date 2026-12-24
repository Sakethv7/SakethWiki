import json

import pytest

import capture_compare
import fact_check
import saved_posts

SITE = "https://www.postgresql.org/docs/current/x.html"
SOURCE = "Read Committed is the [default](https://a.b/c) isolation level in PostgreSQL."
QUOTE = "Read Committed is the default isolation level in PostgreSQL"
FACT = {"kind": "fact", "query": "q", "sites": ["postgresql.org"]}


@pytest.mark.parametrize("post,wiki,why,trusted,action", [
    ("supported", None, "", True, "save"),
    ("contradicted", None, "", True, "leave_out"),
    ("not_settled", None, "", True, "save_unverified"),
    ("supported", "contradicted", "one_is_wrong", True, "correct_wiki"),
    ("supported", "contradicted", "one_is_wrong", False, "ask"),
    ("contradicted", "supported", "one_is_wrong", True, "leave_out"),
    ("contradicted", "contradicted", "both_wrong", True, "correct_wiki"),
    ("supported", "supported", "condition", True, "save_both"),
    ("supported", "contradicted", "version", True, "save_both"),
    ("not_settled", "not_settled", "", True, "ask"),
    ("not_settled", "contradicted", "", True, "ask"),
    ("supported", "not_settled", "one_is_wrong", True, "ask"),
])
def test_decide_follows_the_adr_table(post, wiki, why, trusted, action):
    assert fact_check.decide("fact", post, wiki, why, trusted) == action


@pytest.mark.parametrize("url,trusted", [
    (SITE, True), ("https://docs.python.org/3/library/", True), ("https://huggingface.co/docs/peft", True),
    ("https://huggingface.co/someone/model", False), ("https://discuss.python.org/t/1", False),
    ("https://www.postgresql.org/message-id/1", False), ("https://learn.microsoft.com/en-us/answers/questions/1", False),
    ("https://postgresql.org.evil.com/docs/", False), ("https://evil.com/postgresql.org/docs", False), ("https://arxiv.org/abs/1", False),
])
def test_only_official_pages_are_trusted(url, trusted):
    assert fact_check.is_trusted(url) is trusted


def _answers(monkeypatch, *answers):
    left = list(answers)
    prompts = []

    def complete(**kw):
        prompts.append(kw["messages"][0]["content"])
        return json.dumps(left.pop(0))
    monkeypatch.setattr(fact_check.llm_client, "complete", complete)
    monkeypatch.setattr(fact_check, "search", lambda query, sites: [{"url": SITE, "text": SOURCE}])
    return prompts


def _one(verdict, quote=QUOTE, n=1):
    return {"statements": [{"n": n, "verdict": verdict, "source": 1, "quote": quote}]}


def _split(*verdicts):
    return {"statements": [_one(v, n=i)["statements"][0] for i, v in enumerate(verdicts, 1)]}


@pytest.mark.parametrize("parts,answers,action", [
    (["The level is Serializable, corrected"], [_split("supported", "contradicted"), _one("contradicted")], "leave_out"),
    (["Something small"], [_split("supported", "not_settled")], "save_partly"),   # most of the claim is not in its parts
    (["The level is Read Committed for each statement"], [_split("supported", "not_settled")], "save"),
])
def test_a_bad_split_cannot_confirm_a_claim(monkeypatch, parts, answers, action):
    _answers(monkeypatch, *answers)
    assert fact_check.check_claim("The level is Read Committed for each statement.", {**FACT, "parts": parts})["action"] == action


@pytest.mark.parametrize("verdicts,again,action", [
    (["supported", "supported"], None, "save"),
    (["supported", "not_settled"], None, "save_partly"),
    (["not_settled", "not_settled"], None, "save_unverified"),
    (["supported", "contradicted"], "contradicted", "leave_out"),   # one false fact makes the claim false
    (["supported", "contradicted"], "supported", "save"),
])
def test_each_fact_of_a_claim_is_judged_alone(monkeypatch, verdicts, again, action):
    prompts = _answers(monkeypatch, _split(*verdicts), *([_one(again)] if again else []))
    r = fact_check.check_claim("fact a fact b", {**FACT, "parts": ["fact a", "fact b"]})
    assert r["action"] == action
    assert not again or ("fact b" in prompts[1] and "STATEMENT 2" not in prompts[1])   # only the rejected fact is asked again


def test_a_quote_that_is_not_in_the_source_settles_nothing(monkeypatch):
    _answers(monkeypatch, _one("supported", "Serializable is the default level in PostgreSQL"))
    assert fact_check.check_claim("c", FACT)["action"] == "save_unverified"


def test_a_quote_is_found_through_page_markup(monkeypatch):
    _answers(monkeypatch, _one("supported"))
    r = fact_check.check_claim("c", FACT)
    assert (r["action"], r["source_url"]) == ("save", SITE)


def test_text_after_the_json_is_ignored():
    assert fact_check._json('Here: {"a": {"b": 1}}\n\nNote: {x}') == {"a": {"b": 1}}


@pytest.mark.parametrize("wiki,answers,models,action", [
    (None, ["supported"], ["CLAIM"], "save"),
    (None, ["contradicted", "contradicted"], ["CLAIM", "CONFLICT"], "leave_out"),
    (None, ["contradicted", "supported"], ["CLAIM", "CONFLICT"], "save"),
    (None, ["contradicted", "not_settled"], ["CLAIM", "CONFLICT"], "save_unverified"),
    ("wiki text", ["not_settled"], ["CONFLICT"], "ask"),
])
def test_the_larger_model_judges_disagreements_and_confirms_rejections(monkeypatch, wiki, answers, models, action):
    used, left = [], list(answers)

    def complete(**kw):
        used.append(kw["model"])
        a = left.pop(0)
        return json.dumps({**_one(a), "A": a, "B": a, "source": 1, "quote": QUOTE})
    monkeypatch.setattr(fact_check.llm_client, "complete", complete)
    monkeypatch.setattr(fact_check, "search", lambda query, sites: [{"url": SITE, "text": SOURCE}])
    assert fact_check.check_claim("c", FACT, wiki)["action"] == action
    assert used == [getattr(fact_check, f"{m}_MODEL") for m in models]


def _by_text(monkeypatch, wrong, flip_second=False):
    """A judge that finds the statement with `wrong` in it false, wherever it stands."""
    calls = []

    def complete(**kw):
        lines = [l for l in kw["messages"][0]["content"].splitlines() if l.startswith("STATEMENT")]
        calls.append(lines)
        bad = [wrong in l for l in lines]
        if flip_second and len(calls) == 2:
            bad.reverse()
        a, b = ["contradicted" if x else "supported" for x in bad]
        return json.dumps({"A": a, "B": b, "source": 1, "quote": QUOTE, "why": "one_is_wrong"})
    monkeypatch.setattr(fact_check.llm_client, "complete", complete)
    monkeypatch.setattr(fact_check, "search", lambda query, sites: [{"url": SITE, "text": SOURCE}])
    return calls


def test_a_correction_needs_the_same_answer_in_both_orders(monkeypatch):
    calls = _by_text(monkeypatch, "wiki text")
    assert fact_check.check_claim("post text", FACT, "wiki text")["action"] == "correct_wiki"
    assert len(calls) == 2 and calls[0][0].split(": ")[1] == calls[1][1].split(": ")[1]
    _by_text(monkeypatch, "wiki text", flip_second=True)
    assert fact_check.check_claim("post text", FACT, "wiki text")["action"] == "ask"


def test_a_private_note_is_never_corrected(monkeypatch):
    _by_text(monkeypatch, "wiki text")
    assert fact_check.check_claim("post text", FACT, "wiki text", private=True)["action"] == "ask"


def test_wiki_text_never_reaches_the_search_service(monkeypatch):
    sent = []

    def post(url, **kw):
        sent.append(json.dumps(kw["json"]))
        return fact_check.httpx.Response(200, json={"results": [{"url": SITE, "raw_content": SOURCE}, {"url": "https://evil.com", "raw_content": "x"}]})
    monkeypatch.setenv("TAVILY_API_KEY", "k")
    prompts = _answers(monkeypatch, {"claims": [{"i": 1, "kind": "fact", "query": "from the post", "sites": ["https://www.postgresql.org/docs"]}]},
                       {"A": "supported", "B": "supported", "source": 1, "quote": QUOTE, "why": "none"})
    monkeypatch.setattr(fact_check, "search", SEARCH)
    monkeypatch.setattr(fact_check.httpx, "post", post)
    fact_check.check_post("t", [{"claim": "c", "verdict": "changed", "page_quote": "secret wiki text"}], "post")
    assert "secret" not in sent[0] and "secret" not in prompts[0]
    assert "from the post" in sent[0] and "evil.com" not in prompts[1]


SEARCH = fact_check.search


def test_forum_pages_are_not_a_source(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "k")
    urls = ["https://github.com/someone/repo/issues/1", "https://discuss.pytorch.org/t/1", "https://www.postgresql.org/message-id/1", "https://docs.pytorch.org/a"]
    monkeypatch.setattr(fact_check.httpx, "post", lambda url, **kw: fact_check.httpx.Response(200, json={"results": [{"url": u, "raw_content": "x"} for u in urls]}))
    assert [p["url"] for p in fact_check.search("q", ["pytorch.org", "postgresql.org", "github.com"])] == urls[3:]


def test_the_passage_with_the_rare_words_is_chosen():
    filler = "the level of the thing in the page is that of the other one and " * 20
    page = filler * 8 + "Read Committed is the default isolation level." + filler * 8
    assert "Read Committed" in fact_check._passages(page, "the default isolation level in the page is Read Committed")


def test_a_long_claim_can_conflict_with_a_short_quote(monkeypatch):
    claim = "PostgreSQL defaults to Read Committed isolation, in which each SQL statement observes a snapshot taken at the moment that statement begins execution."
    quote = "PostgreSQL uses Serializable as its default transaction isolation level"
    monkeypatch.setattr(capture_compare.llm_client, "complete", lambda **kw: json.dumps({"claims": [{"i": 1, "verdict": "conflicts", "page_quote": quote}]}))
    assert capture_compare._diff_claims([claim], f"- {quote}.")[0]["verdict"] == "conflicts"


def test_a_search_failure_is_an_error_and_not_a_verdict(monkeypatch):
    monkeypatch.setenv("TAVILY_API_KEY", "k")
    monkeypatch.setattr(fact_check.httpx, "post", lambda url, **kw: fact_check.httpx.Response(432, json={}))
    with pytest.raises(fact_check.SearchError, match="432"):
        fact_check.search("q", ["postgresql.org"])


# ── corrections ──────────────────────────────────────────────────────────────

WRONG = "The default level is Serializable."
PAGE = ("---\ntitle: \"P\"\nsources: []\nlast_updated: 2026-01-01\nentry_count: 1\n---\n\n# P\n\n> **Current understanding** 🔵\n> Old summary.\n> *— created*\n\n"
        f"## [Old]() · 2026-01-01\n\n- {WRONG} It uses MVCC.\n\n## [Mine](lekhni:my note) · 2026-01-02\n\n- Work text.\n")
FIX = {"claim": "The default level is Read Committed.", "kind": "fact", "post": "supported", "wiki": "contradicted", "wiki_quote": WRONG,
       "why_different": "one_is_wrong", "version": "", "source_url": SITE, "quote": QUOTE, "action": "correct_wiki"}
GOOD_EDIT = {"old": WRONG, "new": "The default level is Read Committed."}


@pytest.mark.parametrize("edits,safe", [
    ([GOOD_EDIT], True),
    ([{"old": "text that is not there", "new": "x"}], False),
    ([{"old": "It uses MVCC.", "new": "It uses locks."}], False),      # the wrong text stays
    ([GOOD_EDIT, {"old": "- Work text.", "new": "- Other."}], False),   # touches a private note
    ([{"old": WRONG, "new": "x" * 400}], False),
    ([], False),
])
def test_only_safe_edits_are_used(monkeypatch, edits, safe):
    monkeypatch.setattr(fact_check.llm_client, "complete", lambda **kw: json.dumps({"edits": edits}))
    assert bool(fact_check.page_edits(PAGE, FIX, lambda t: saved_posts._is_private(PAGE, t))) is safe


def test_the_top_summary_is_private_if_a_section_is():
    assert saved_posts._is_private(PAGE, "Old summary.") and saved_posts._is_private(PAGE, "Work text.")
    assert not saved_posts._is_private(PAGE, WRONG)


def test_old_wrong_text_is_not_compared_again_but_later_sections_are():
    page = PAGE + "\n## Corrections\n\n- it said X.\n\n## [Later]() · 2026-02-02\n\n- Later claim.\n"
    body = capture_compare.comparable_body(page)
    assert "it said X" not in body and "Later claim." in body and WRONG in body
    fixed = fact_check.apply_edits(page.replace("it said X", WRONG), [GOOD_EDIT])
    assert fixed.count(WRONG) == 1 and "title: \"P\"" in fixed   # the copy under Corrections stays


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


URL = "https://x.com/i/status/42"


def _checked(monkeypatch, facts, claims, target="p"):
    item = {"title": "New", "summary": [c["claim"] for c in claims], "suggested_page": "p", "tags": [], "url": URL}
    report = {"band": "conflict", "target_page": target, "target_hash": capture_compare.page_hash("p"), "score": 1.0, "reason": "", "claims": claims if target else []}
    monkeypatch.setattr(fact_check, "check_post", lambda *a: [dict(f) for f in facts])
    monkeypatch.setattr(fact_check, "page_edits", lambda *a: [GOOD_EDIT])
    action, reason = saved_posts.check_facts(item, report, "")
    return {"url": URL, "action": action, "title": "New", "page": "p", "reason": reason, "item": {**item, "conflict_report": report}}


def _fact(claim, action, **kw):
    return {**FIX, "claim": claim, "action": action, "wiki_quote": None, "wiki": None, **kw}


def _claim(text, verdict="new", quote=None):
    return {"claim": text, "verdict": verdict, "page_quote": quote}


def test_a_correction_keeps_the_old_text_and_can_be_undone(vault, monkeypatch):
    r = _checked(monkeypatch, [FIX, _fact("A new view.", "save_as_view"), _fact("False thing.", "leave_out")],
                 [_claim(FIX["claim"], "conflicts", WRONG), _claim("A new view."), _claim("False thing.")])
    assert r["action"] == "append"
    saved_posts.save_all([r])
    text = (vault / "cs" / "p.md").read_text(encoding="utf-8")
    assert "- The default level is Read Committed. It uses MVCC." in text
    assert f'the page said "{WRONG}"' in text and SITE in text
    assert f"- The default level is Read Committed. ([source]({SITE}))" in text   # the true claim can hold more than the fix
    assert "A new view. *(author's view)*" in text and "False thing" not in text and "CONTRADICTION" not in text
    assert saved_posts.undo("42").startswith("Undone")
    assert (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE


def test_a_correction_with_nothing_new_adds_no_section(vault, monkeypatch):
    both_wrong = {**FIX, "claim": "The default level is Read Uncommitted.", "post": "contradicted"}
    r = _checked(monkeypatch, [both_wrong], [_claim(both_wrong["claim"], "conflicts", WRONG)])
    saved_posts.save_all([r])
    text = (vault / "cs" / "p.md").read_text(encoding="utf-8")
    assert "## Corrections" in text and "[New]" not in text and "Uncommitted" not in text
    assert saved_posts.read_ledger()["42"]["action"] == "append"


def test_a_failed_save_leaves_the_page_as_it_was(vault, monkeypatch):
    r = _checked(monkeypatch, [FIX, _fact("New.", "save")], [_claim(FIX["claim"], "conflicts", WRONG), _claim("New.")])

    def fail(item):
        raise OSError("disk full")
    monkeypatch.setattr(saved_posts.wiki.wiki_writer, "write_approved", fail)
    saved_posts.save_all([r])
    assert r["action"] == "failed" and (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE


def test_a_page_edited_after_the_check_is_not_corrected(vault, monkeypatch):
    r = _checked(monkeypatch, [FIX], [_claim(FIX["claim"], "conflicts", WRONG)])
    mine = PAGE + "\nmy edit\n"
    (vault / "cs" / "p.md").write_text(mine, encoding="utf-8")
    saved_posts.save_all([r])
    assert r["action"] == "hold" and (vault / "cs" / "p.md").read_text(encoding="utf-8") == mine
    assert SITE in saved_posts.queue_manager.get_all()[0]["conflict_report"]["reason"]


def test_an_open_disagreement_waits_with_its_evidence(vault, monkeypatch):
    ask = {**FIX, "action": "ask", "source_url": "", "quote": "", "post": "not_settled", "wiki": "not_settled"}
    r = _checked(monkeypatch, [ask, _fact("Maybe.", "save_unverified")], [_claim(FIX["claim"], "conflicts", WRONG), _claim("Maybe.")])
    saved_posts.save_all([r])
    queued = saved_posts.queue_manager.get_all()[0]
    assert WRONG in queued["conflict_report"]["reason"] and "Maybe. *(unverified)*" in queued["summary"]
    assert (vault / "cs" / "p.md").read_text(encoding="utf-8") == PAGE


def test_a_post_with_only_false_claims_is_skipped_with_the_reason(vault, monkeypatch):
    r = _checked(monkeypatch, [_fact("False thing.", "leave_out", post="contradicted")], [_claim("False thing.")], target=None)
    assert r["action"] == "skip" and QUOTE in r["reason"]


def test_a_fact_check_that_fails_saves_nothing(monkeypatch):
    def down(*a):
        raise fact_check.SearchError("Tavily returned 432")
    monkeypatch.setattr(saved_posts, "read_thread", lambda url: [{"id": "42", "text": "x" * 2000, "author": {"id": "me"}}])
    monkeypatch.setattr(saved_posts, "extract_useful", lambda *a: {"title": "t", "source_verdict": "ingest", "summary": ["c"], "suggested_page": "t"})
    monkeypatch.setattr(saved_posts, "stated_claims", lambda claims, *a: claims)
    monkeypatch.setattr(capture_compare, "build_report", lambda *a, **kw: {"band": "distinct", "target_page": None, "claims": [], "reason": ""})
    monkeypatch.setattr(fact_check, "check_post", down)
    r = saved_posts.review_post(URL)
    assert r["action"] == "failed" and r["reason"].startswith("SearchError")


def test_a_post_that_does_not_fit_in_the_search_limit_waits_and_searches_nothing(monkeypatch):
    monkeypatch.setattr(fact_check, "_reserved", fact_check.MAX_SEARCHES - 1)
    plan = {"kind": "fact", "query": "q", "sites": ["redis.io"]}
    monkeypatch.setattr(fact_check, "sort_claims", lambda claims, title: [dict(plan) for _ in claims])
    monkeypatch.setattr(fact_check, "search", lambda *a: pytest.fail("must not search"))
    claims = [{"claim": c, "verdict": "new"} for c in ("a", "b")]
    with pytest.raises(fact_check.SearchLimit):
        fact_check.check_post("t", claims, "post")
    assert fact_check._reserved == fact_check.MAX_SEARCHES - 1   # nothing was taken
    assert fact_check.reserve_searches(1) and not fact_check.reserve_searches(1)
