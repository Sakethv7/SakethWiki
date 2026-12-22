"""
Pick the wiki page a clip belongs to, by meaning.

capture_compare.pick_target compares words, so it misses a page that says the
same thing in other words. Here the search index proposes a few pages and one
Haiku call picks one of them or none. Reads the vault. Never writes.
Used by the saved-posts trial. See docs/saved-posts-pipeline/ (ADR 8).
"""
from __future__ import annotations

import json
import re
from typing import Optional

import capture_compare
import identity
import llm_client
import memory_store
import vault_reader

_MODEL = "claude-haiku-5-5"   # 4.5 filed 9 of 15 unrelated clips on a page; see calibrate_match.py
MAX_CANDIDATES = 8
_DATED = re.compile(r"^\d{4}-\d\d-\d\d-")   # lecture and capture records, not concept pages
UNDERSTANDING_CHARS = 350

_PROMPT = """You file notes in a personal wiki. Each page covers one concept and grows as new sources arrive.
Decide which existing page this new clip belongs on.

NEW CLIP
Title: {title}
Claims:
{claims}

EXISTING PAGES
{pages}

Find the closest page, then say how it relates to the clip:
- same: the page is about the clip's main subject. Different wording does not matter.
- part: the clip's main subject is one clear part of the page's concept, so a reader would look for it there.
- neighbor: the page is in the same field but about another subject. Two tools, methods or problems of one field are neighbors.
- none: nothing here is close.

Return ONLY this JSON: {{"page": <number, or 0>, "relation": "same|part|neighbor|none"}}"""


def candidates(item: dict, limit: int = MAX_CANDIDATES) -> list[dict]:
    """Closest pages from the search index. The extractor's own suggestion comes first if it exists."""
    query = " ".join([item.get("title", ""), *item.get("key_concepts", []), *capture_compare.clip_claims(item)])
    found = [h["page_name"] for h in memory_store.search(query, limit=limit * 2) if not _DATED.match(h["page_name"])]
    suggested = identity.resolve_slug(item.get("suggested_page", "") or "")
    slugs = list(dict.fromkeys(([suggested] if suggested else []) + found))
    pages = []
    for slug in slugs:
        content = vault_reader.read_page(slug)
        if content:
            pages.append({"slug": slug, "content": content})
    return pages[:limit]


def _describe(number: int, page: dict) -> str:
    body = capture_compare._strip_frontmatter(page["content"])
    current = re.search(r"> \*\*Current understanding.*?\n((?:>.*\n?)+)", body)
    about = " ".join((current.group(1) if current else body[:UNDERSTANDING_CHARS]).replace(">", " ").split())
    headings = [re.sub(r"\]\(.*?\)|\[|· \d{4}-\d\d-\d\d", "", h).strip() for h in re.findall(r"^## (.+)$", body, re.M)]
    return f"{number}. {page['slug']}\n   About: {about[:UNDERSTANDING_CHARS]}\n   Sections: {'; '.join(headings[:6])}"


def pick_page(item: dict) -> tuple[Optional[str], float]:
    """Same contract as capture_compare.pick_target: (slug or None, word overlap).

    Asks twice. A page counts only if both answers name it: a new page is better than a wrong page.
    """
    pages = candidates(item)
    if not pages:
        return None, 0.0
    page = _ask(item, pages)
    if page is None or _ask(item, pages) is not page:
        return None, 0.0
    overlap = capture_compare._containment(capture_compare._tokens(capture_compare._clip_text(item)),
                                           capture_compare._tokens(page["content"]))
    return page["slug"], overlap


def _ask(item: dict, pages: list[dict]) -> Optional[dict]:
    raw = llm_client.complete(
        task="page_match",
        model=_MODEL,
        max_tokens=2000,   # newer models spend part of this on hidden reasoning
        messages=[{"role": "user", "content": _PROMPT.format(
            title=item.get("title", ""),
            claims="\n".join(f"- {c}" for c in capture_compare.clip_claims(item)),
            pages="\n".join(_describe(i, p) for i, p in enumerate(pages, start=1)),
        )}],
    )
    # The model sometimes adds a sentence around the JSON, so take only the object.
    answer = re.search(r"\{.*?\}", raw, re.S)
    if not answer:
        raise ValueError(f"no page number in the answer: {raw[:100]}")
    data = json.loads(answer.group(0))
    choice = int(data.get("page") or 0)
    if data.get("relation") not in ("same", "part") or not 1 <= choice <= len(pages):
        return None
    return pages[choice - 1]
