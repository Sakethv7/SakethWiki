"""
Writes approved queue items to the Obsidian vault with knowledge evolution.

Evolution model — each new source is classified against existing understanding:
  extends    → adds new depth/breadth, understanding grows
  refines    → corrects or clarifies a specific point
  supersedes → old info is now outdated, flagged in the page
  duplicates → already known, source logged but section not appended
  contradicts→ conflict flagged for human attention

Each concept page has a living "Current understanding" block at the top
that gets rewritten on every write. Source evidence accumulates below it.
"""
import json
import os
import re
from datetime import datetime
from pathlib import Path

# Auto-load .env from project root
_env_path = Path(__file__).parent.parent / ".env"
if _env_path.exists():
    for _line in _env_path.read_text().splitlines():
        _line = _line.strip()
        if _line and not _line.startswith("#") and "=" in _line:
            _k, _, _v = _line.partition("=")
            _k, _v = _k.strip(), _v.strip()
            if _v:
                if not os.environ.get(_k):  # already-set vars win
                    os.environ[_k] = _v

import capture_compare
import identity
import llm_client

EVOLUTION_TYPES = ("extends", "refines", "supersedes", "duplicates", "contradicts")

# Tags that signal a domain — used to route pages to the right subfolder
_HUMANITIES_TAGS = {"History", "Geopolitics", "Politics", "Geography", "Philosophy", "Culture", "IR"}
_SCIENCE_TAGS    = {"Physics", "Math", "Chemistry", "Biology", "Statistics"}

def _domain_folder(item: dict) -> str:
    """Derive vault subfolder from item tags. Defaults to 'cs'."""
    tags = set(item.get("tags", []))
    if tags & _HUMANITIES_TAGS:
        return "humanities"
    if tags & _SCIENCE_TAGS:
        return "science"
    return "cs"


class ArchiveError(Exception):
    """The old page could not be copied to meta/replaced. Nothing was written."""


def _archive_page(page_path: Path, vault: Path) -> Path:
    """Copy a page to _wiki/meta/replaced/<slug>-<timestamp>.md before it is replaced."""
    dest_dir = vault / "_wiki" / "meta" / "replaced"
    dest = dest_dir / f"{page_path.stem}-{datetime.now().strftime('%Y%m%d-%H%M%S')}.md"
    try:
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(page_path.read_bytes())
    except OSError as e:
        raise ArchiveError(str(e)) from e
    return dest


def _free_slug(base: str) -> str:
    """base-2, base-3, ... until no page uses the slug."""
    n = 2
    while capture_compare.find_page_path(f"{base}-{n}"):
        n += 1
    return f"{base}-{n}"


def _add_related_link(page_path: Path, other_slug: str) -> None:
    """Additive only: append a Related line to a page."""
    text = page_path.read_text(encoding="utf-8")
    line = f"- Related: [[{other_slug}]]"
    if line in text:
        return
    sep = "" if text.endswith("\n") else "\n"
    head = "" if "\n## Related\n" in text else "\n## Related\n"
    _atomic_write(page_path, f"{text}{sep}{head}{line}\n")


def _forced_evolution_type(report: dict) -> str:
    """Evolution type for an append the user chose. Never 'duplicates'."""
    verdicts = {c.get("verdict") for c in report.get("claims", [])}
    if "conflicts" in verdicts:
        return "contradicts"
    if "changed" in verdicts:
        return "refines"
    return "extends"


# ── public API ────────────────────────────────────────────────────────────────

def write_approved(item: dict) -> str:
    """
    Takes an approved queue item, evolves the concept page, and writes it.
    Returns the relative path of the file written plus evolution metadata.
    """
    vault = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))
    domain      = item.get("domain") or _domain_folder(item)
    domain_dir  = vault / "_wiki" / domain
    sources_dir = vault / "_wiki" / "sources"
    domain_dir.mkdir(parents=True, exist_ok=True)
    sources_dir.mkdir(parents=True, exist_ok=True)

    page_name = identity.resolve_slug(item.get("suggested_page", "general"))
    # Check legacy folders (concepts/, lectures/) in case a file predates domain routing
    page_path = domain_dir / f"{page_name}.md"
    for legacy_dir in ["concepts", "lectures"]:
        candidate = vault / "_wiki" / legacy_dir / f"{page_name}.md"
        if candidate.exists():
            page_path = candidate
            break

    # A resolution the user chose in the conflict review overrides the default routing.
    resolution = item.get("resolution")
    report = item.get("conflict_report") or {}
    target = report.get("target_page")
    target_path = capture_compare.find_page_path(target) if target else None
    forced_type = None
    related_target = None
    if resolution in ("append", "replace", "merge") and target_path:
        page_name, page_path = target_path.stem, target_path
        if resolution == "append":
            forced_type = _forced_evolution_type(report)
    elif resolution == "keep_both" and (target_path or page_path.exists()):
        related_target = target_path or page_path
        if capture_compare.find_page_path(page_name):  # suffix only if the name is taken
            page_name = _free_slug(page_name)
        page_path = domain_dir / f"{page_name}.md"
    elif resolution in ("replace", "merge"):
        if resolution == "merge":
            raise ValueError("merge target page not found")
        resolution = None  # target vanished: fall back to a normal write

    section = _format_section(item)
    # New pages are titled from their own slug (matters for keep_both's "x-2")
    page_item = {**item, "suggested_page": page_name} if resolution in ("keep_both", "replace") else item

    if resolution == "merge":
        # The user approved the merged body in the preview. Archive first, then one atomic write.
        item["_archived"] = str(_archive_page(page_path, vault).relative_to(vault))
        evolution = {
            "evolution_type": "refines",
            "evolution_reason": "clip merged into page by user",
            "updated_understanding": _distill_insight(item.get("summary", [])),
        }
        new_content = _merge_page(page_path.read_text(encoding="utf-8"), item.get("merged_body", ""), item)
    elif resolution == "replace":
        item["_archived"] = str(_archive_page(page_path, vault).relative_to(vault))
        evolution = {
            "evolution_type": "supersedes",
            "evolution_reason": "page replaced by user",
            "updated_understanding": _distill_insight(item.get("summary", [])),
        }
        new_content = _create_page(page_name, page_item, section, evolution)
    elif page_path.exists():
        existing = page_path.read_text(encoding="utf-8")
        evolution = _analyze_evolution(existing, item)
        if forced_type:
            evolution["evolution_type"] = forced_type
        evo_type = evolution.get("evolution_type", "extends")

        if evo_type == "duplicates":
            # Already know this — log it but don't clutter the page
            _append_log(item, page_path, note="duplicate — not appended")
            return str(page_path.relative_to(vault)) + " [duplicate, not written]"

        new_content = _evolve_page(existing, section, item, evolution)
    else:
        evolution = {"evolution_type": "extends", "evolution_reason": "initial entry", "updated_understanding": _distill_insight(item.get("summary", []))}
        new_content = _create_page(page_name, page_item, section, evolution)

    _atomic_write(page_path, new_content)

    if related_target:
        try:
            _add_related_link(related_target, page_name)
            _add_related_link(page_path, related_target.stem)
        except OSError:
            pass

    # Auxiliary writes
    try:
        _write_source_record(item, evolution)
    except Exception:
        pass
    try:
        _update_index(domain_dir, vault)
    except Exception:
        pass
    _append_log(item, page_path, note=evolution.get("evolution_type", ""))

    # Lecture archive: write a browsable record to _wiki/lectures/ for image-sourced items
    if item.get("source_type") == "lecture":
        try:
            _write_lecture_archive(item, vault)
        except Exception:
            pass

    # Attach evolution info to item so callers can surface it
    item["_evolution"] = evolution
    return str(page_path.relative_to(vault))


# ── evolution engine ──────────────────────────────────────────────────────────

def _analyze_evolution(existing_content: str, item: dict) -> dict:
    """
    Use Haiku to classify how new info relates to existing page understanding.
    Returns: {evolution_type, evolution_reason, updated_understanding}
    """
    # Strip frontmatter and cap body for token efficiency
    body = _strip_frontmatter(existing_content)[:2000]
    summary = "\n".join(f"- {b}" for b in item.get("summary", []))
    key_insight = _distill_insight(item.get("summary", []))
    source_title = item.get("title", "Untitled")

    # Extract current understanding block if it exists
    current_match = re.search(r"> \*\*Current understanding.*?\*\*(.*?)(?=\n\n|\n##|\Z)", body, re.DOTALL)
    current_understanding = current_match.group(0).strip() if current_match else body[:400]

    prompt = f"""You are managing a personal ML/AI knowledge wiki. A new source is being added to an existing concept page.

EXISTING PAGE (excerpt):
{current_understanding}

---
FULL PAGE BODY (for context):
{body[:1500]}

---
NEW SOURCE: "{source_title}"
Summary:
{summary}

Key insight: {key_insight}

Classify how this new information relates to what's already on the page.
Return ONLY a JSON object with exactly these fields:
{{
  "evolution_type": "<extends|refines|supersedes|duplicates|contradicts>",
  "evolution_reason": "<one crisp sentence: why/how the understanding changes, or why it's a duplicate>",
  "updated_understanding": "<1-3 sentences: the BEST current synthesis of this concept incorporating both old and new info.>"
}}

How sure updated_understanding may sound:
- A bullet that ends with a source link is a checked fact. State it plainly.
- A bullet marked (unverified) is not proven. A bullet marked (author's view) is an opinion.
- Each sentence that uses such a bullet must say so in its own words, for example "One post claims that ... (not verified)" or "One author advises ...".
- If most new bullets are marked, start updated_understanding with "According to one post, not verified:" or "One author argues that".
- Keep any such wording that the page already uses.
- Do not copy the marks or the links, and do not count claims.

Definitions:
- extends: genuinely new angle, depth, or sub-topic not covered before
- refines: corrects, sharpens, or replaces a specific claim in the existing understanding
- supersedes: a significant part of the existing understanding is now outdated or wrong
- duplicates: the new source covers the same ground already captured — no new understanding
- contradicts: the new source conflicts with existing content in a way that needs human review

Be strict about duplicates — if the core insight is already captured, call it a duplicate."""

    try:
        raw = llm_client.complete(
            task="evolution_classify",
            model="claude-haiku-5-5",   # 4.5 stated unverified claims as facts in 3 of 8 summaries
            max_tokens=1500,
            messages=[{"role": "user", "content": prompt}],
            expect_json=True,
            required_json_keys=["evolution_type", "evolution_reason", "updated_understanding"],
        ).strip()
        # Strip markdown fences if present
        if "```" in raw:
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        result = json.loads(raw.strip())
        if result.get("evolution_type") not in EVOLUTION_TYPES:
            result["evolution_type"] = "extends"
        return result
    except Exception:
        # Fallback: always extend on error — never drop content, and keep the old understanding
        old = re.search(r"> \*\*Current understanding[^\n]*\n((?:>.*\n?)+)", _strip_frontmatter(existing_content))
        kept = " ".join(l[1:].strip() for l in old.group(1).splitlines() if not l.startswith(("> *—", "> *Claims on this page"))).strip() if old else ""
        return {
            "evolution_type": "extends",
            "evolution_reason": "new source added",
            "updated_understanding": kept or _distill_insight(item.get("summary", [])),
        }


def _merge_page(existing: str, merged_body: str, item: dict) -> str:
    """Keep the old frontmatter with updated counters. Use the approved merged body as the page text."""
    m = re.match(r"\A(---\n.*?\n---\n?)", existing, flags=re.DOTALL)
    front = m.group(1) if m else ""
    today = datetime.now().strftime("%Y-%m-%d")
    front = re.sub(r"(last_updated:\s*)[\d-]+", f"\\g<1>{today}", front)
    front = re.sub(r"(entry_count:\s*)(\d+)", lambda x: x.group(1) + str(int(x.group(2)) + 1), front)
    front = re.sub(r"(understanding_version:\s*)(\d+)", lambda x: x.group(1) + str(int(x.group(2)) + 1), front)
    front = re.sub(r"last_evolution:.*", 'last_evolution: "refines · clip merged into page"', front)
    url = item.get("url", "")
    if url and url not in front:
        front = re.sub(
            r'(sources:\s*\[)([^\]]*?)(\])',
            lambda x: x.group(1) + (x.group(2).rstrip() + ', ' if x.group(2).strip() else '') + f'"{url}"' + x.group(3),
            front, count=1,
        )
    return front + ("\n" if front and not front.endswith("\n\n") else "") + merged_body.strip() + "\n"


def _evolve_page(existing: str, section: str, item: dict, evolution: dict) -> str:
    """
    Update an existing page with new content and evolved understanding block.
    """
    today = datetime.now().strftime("%Y-%m-%d")
    source_url = item.get("url", "")
    evo_type    = evolution.get("evolution_type", "extends")
    evo_reason  = evolution.get("evolution_reason", "")
    new_understanding = evolution.get("updated_understanding", "")

    # Update frontmatter counters
    existing = re.sub(r"(last_updated:\s*)[\d-]+", f"\\g<1>{today}", existing)
    def _inc(m): return m.group(1) + str(int(m.group(2)) + 1)
    existing = re.sub(r"(entry_count:\s*)(\d+)", _inc, existing)
    # Bump understanding_version
    def _inc_ver(m): return m.group(1) + str(int(m.group(2)) + 1)
    if re.search(r"understanding_version:\s*\d+", existing):
        existing = re.sub(r"(understanding_version:\s*)(\d+)", _inc_ver, existing)
    else:
        # Insert it before last_updated
        existing = re.sub(r"(last_updated:)", r"understanding_version: 2\n\1", existing, count=1)
    # Record evolution type
    if re.search(r"last_evolution:", existing):
        existing = re.sub(r"last_evolution:.*", f'last_evolution: "{evo_type} · {evo_reason}"', existing)
    else:
        existing = re.sub(r"(last_updated:)", f'last_evolution: "{evo_type} · {evo_reason}"\n\\1', existing, count=1)

    # Append source URL to sources list if not already there
    if source_url and source_url not in existing:
        existing = re.sub(
            r'(sources:\s*\[)([^\]]*?)(\])',
            lambda m: m.group(1) + (m.group(2).rstrip() + ', ' if m.group(2).strip() else '') + f'"{source_url}"' + m.group(3),
            existing, count=1,
        )

    # Update or insert the Current Understanding block
    evo_badge = {"extends": "🔵", "refines": "🟡", "supersedes": "🟠", "contradicts": "🔴"}.get(evo_type, "🔵")
    understanding_block = (
        f"> **Current understanding** {evo_badge}\n"
        f"> {new_understanding}\n"
        f"> *— evolved {today} · {evo_type}: {evo_reason}*"
    )

    # Replace existing understanding block if present, otherwise insert after page heading
    if re.search(r"> \*\*Current understanding", existing):
        existing = re.sub(
            r"> \*\*Current understanding\*\*.*?(?=\n\n|\n##|\n?\Z)",
            understanding_block,
            existing, count=1, flags=re.DOTALL,
        )
    else:
        # Insert after the # Title line
        existing = re.sub(
            r"(^# .+\n)",
            f"\\1\n{understanding_block}\n",
            existing, count=1, flags=re.MULTILINE,
        )

    # Add superseded warning inline if needed
    if evo_type == "supersedes":
        section = f"⚠️ *This source supersedes earlier understanding: {evo_reason}*\n\n" + section
    elif evo_type == "contradicts":
        section = f"⚠️ *CONTRADICTION flagged — review manually: {evo_reason}*\n\n" + section

    return _with_trust_line(existing.rstrip() + "\n\n" + section + "\n")


# ── how far to trust a page ───────────────────────────────────────────────────

def trust_line(page: str) -> str:
    """Count the labels of the claims. Made in code, so a model cannot change it."""
    sections = [s for s in re.split(r"(?m)^(?=## )", _strip_frontmatter(page))[1:] if not s.startswith(("## Corrections", "## Related"))]
    claims = [line for s in sections for line in s.splitlines() if line.startswith("- ")]
    source = sum("([source](" in c for c in claims)
    unverified = sum("*(unverified)*" in c for c in claims)
    views = sum("*(author's view)*" in c for c in claims)
    return (f"> *Claims on this page: {source} with a source, {unverified} unverified, {views} author's views, "
            f"{len(claims) - source - unverified - views} not checked.*")


def _with_trust_line(page: str) -> str:
    """Write the counts below the summary, in place of older counts."""
    page = re.sub(r"(?m)^> \*Claims on this page:.*\n", "", page)
    return re.sub(r"> \*\*Current understanding\*\*.*\n(?:>(?! \*—).*\n)*", lambda m: m.group(0) + trust_line(page) + "\n", page, count=1)


# ── page creation ─────────────────────────────────────────────────────────────

def _create_page(page_name: str, item: dict, section: str, evolution: dict) -> str:
    tags = item.get("tags", [])
    source_url = item.get("url", "")
    today = datetime.now().strftime("%Y-%m-%d")
    display_title = item.get("suggested_page", page_name).replace("-", " ").title()
    initial_understanding = evolution.get("updated_understanding", _distill_insight(item.get("summary", [])))

    tags_str = "[" + ", ".join(tags) + "]"
    sources_str = '["' + source_url + '"]' if source_url else "[]"

    frontmatter = f"""---
title: "{display_title}"
date: {today}
tags: {tags_str}
sources: {sources_str}
last_updated: {today}
understanding_version: 1
last_evolution: "extends · initial entry"
entry_count: 1
---

# {display_title}

> **Current understanding** 🔵
> {initial_understanding}
> *— created {today} · initial entry*

"""
    return _with_trust_line(frontmatter + section + "\n")


# ── section formatting ────────────────────────────────────────────────────────

def _format_section(item: dict) -> str:
    """Pure Python template — deterministic, no LLM."""
    source_url    = item.get("url", "")
    source_title  = item.get("title", "Untitled")
    summary_bullets = item.get("summary", [])
    wikilinks     = item.get("suggested_wikilinks", [])
    today         = datetime.now().strftime("%Y-%m-%d")

    bullets  = "\n".join(f"- {b}" for b in summary_bullets)
    table = _summary_to_table(summary_bullets)
    normalized = [_wikilink_to_kebab(w) for w in wikilinks]
    related  = ", ".join(f"[[{w}]]" for w in normalized) if normalized else ""
    key_insight = _distill_insight(summary_bullets)

    section = f"## [{source_title}]({source_url}) · {today}\n\n"
    if table:
        section += "**Insight map**\n\n" + table + "\n\n"
    section += f"{bullets}\n\n**Key insight:** {key_insight}\n"
    if related:
        section += f"\nRelated: {related}\n"

    refs = [r for r in item.get("references", []) if r and r.startswith("http")]
    if refs:
        section += "\n**Links:** " + " · ".join(f"[↗]({r})" for r in refs) + "\n"

    diagram = item.get("diagram", "").strip()
    if diagram:
        section += f"\n```mermaid\n{diagram}\n```\n"

    section += "\n---"
    return section


def _summary_to_table(summary_bullets: list[str]) -> str:
    """
    Render a compact markdown table for scannability.
    Deterministic heuristic split:
    - Left: core claim
    - Right: why-it-matters / mechanism
    """
    rows = []
    for b in summary_bullets or []:
        text = " ".join(str(b).split())
        if not text:
            continue
        left, right = _split_claim(text)
        # Escape pipes so markdown table doesn't break
        left = left.replace("|", "\\|")
        right = right.replace("|", "\\|")
        rows.append((left, right))
    if len(rows) < 2:
        return ""
    out = ["| Insight | Why it matters |", "|---|---|"]
    out.extend([f"| {l} | {r} |" for l, r in rows])
    return "\n".join(out)


def _split_claim(text: str) -> tuple[str, str]:
    # Prefer em-dash style split, then semicolon/colon, else midpoint fallback
    for sep in [" — ", "; ", ": "]:
        if sep in text:
            a, b = text.split(sep, 1)
            return a.strip(), b.strip()
    words = text.split()
    if len(words) < 10:
        return text, "Context retained from source."
    pivot = max(6, min(len(words) - 3, len(words) // 2))
    return " ".join(words[:pivot]).strip(), " ".join(words[pivot:]).strip()


# ── vault index / log ─────────────────────────────────────────────────────────

def _update_index(concepts_dir: Path = None, vault: Path = None) -> None:
    if concepts_dir is None:
        concepts_dir = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault")) / "_wiki" / "concepts"
    if vault is None:
        vault = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))
    index_path = vault / "_wiki" / "index.md"
    today = datetime.now().strftime("%Y-%m-%d")
    pages = []
    for md_file in sorted(concepts_dir.glob("*.md")):
        content = md_file.read_text(encoding="utf-8")
        meta = _parse_frontmatter(content)
        tags = meta.get("tags", [])
        tags_str = ", ".join(tags) if isinstance(tags, list) else str(tags)
        entry_count  = meta.get("entry_count", 1)
        last_updated = meta.get("last_updated", today)
        evo_version  = meta.get("understanding_version", "1")
        pages.append(f"| [[{md_file.stem}]] | {tags_str} | {entry_count} | v{evo_version} | {last_updated} |")

    total_entries = sum(
        int(_parse_frontmatter(f.read_text()).get("entry_count", 1))
        for f in concepts_dir.glob("*.md")
    )

    rows = "\n".join(pages) if pages else "| — | — | — | — | — |"
    index_content = f"""# SakethWiki Index

Last updated: {today}
Total pages: {len(pages)}
Total entries: {total_entries}

## Concepts
| Page | Tags | Entries | Understanding | Last Updated |
|------|------|---------|---------------|--------------|
{rows}

## Recent Sources
"""
    log_path = vault / "_wiki" / "log.md"
    if log_path.exists():
        log_lines = log_path.read_text(encoding="utf-8").splitlines()
        recent = []
        i = len(log_lines) - 1
        while i >= 0 and len(recent) < 10:
            line = log_lines[i].strip()
            if line.startswith("Source:"):
                recent.append("- " + line[len("Source:"):].strip())
            i -= 1
        if recent:
            index_content += "\n".join(reversed(recent)) + "\n"

    _atomic_write(index_path, index_content)


def _append_log(item: dict, page_path: Path, note: str = "") -> None:
    vault = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))
    log_path = vault / "_wiki" / "log.md"
    today = datetime.now().strftime("%Y-%m-%d %H:%M")
    tags = item.get("tags", [])
    tags_str = "[" + ", ".join(tags) + "]"
    source_url = item.get("url", "")
    rel_path = str(page_path.relative_to(vault))
    note_line = f"\nNote: {note}" if note else ""

    entry = f"""
## {today} · ingest
Source: {source_url}
Written to: {rel_path}
Tags: {tags_str}{note_line}
"""
    try:
        if log_path.exists():
            log_path.chmod(0o644)
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(entry)
    except Exception:
        pass


def _write_source_record(item: dict, evolution: dict = None) -> None:
    """Write a full source record to _wiki/sources/."""
    vault = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))
    sources_dir = vault / "_wiki" / "sources"
    source_url = item.get("url", "")
    today = datetime.now().strftime("%Y-%m-%d")
    slug = _slug(item.get("title", "untitled"))[:60]
    source_path = sources_dir / f"{today}-{slug}.md"

    lenses = item.get("lenses", {})
    synthesis = item.get("synthesis", "")
    open_questions = item.get("open_questions", [])

    deep_section = ""
    if lenses:
        lens_blocks = ""
        for key, lens in lenses.items():
            confidence = lens.get("confidence", "")
            conf_badge = {"high": "🟢", "medium": "🟡", "low": "🔴"}.get(confidence, "")
            lens_blocks += f"\n### {lens.get('label', key)} {conf_badge}\n{lens.get('finding', '')}\n"
        deep_section = f"\n## Deep Research\n{lens_blocks}"
        if synthesis:
            deep_section += f"\n### Synthesis\n{synthesis}\n"
        if open_questions:
            deep_section += f"\n### Open Questions\n{chr(10).join(f'- {q}' for q in open_questions)}\n"

    clip = f"\n**Not watched:** {item['clip_seconds']} s of video" if item.get("clip_seconds") else ""
    speech_section = f"\n## Video\n{item['clip_transcript']}\n" if item.get("clip_transcript") else ""
    evo_section = ""
    if evolution:
        evo_type   = evolution.get("evolution_type", "")
        evo_reason = evolution.get("evolution_reason", "")
        evo_section = f"\n## Knowledge Evolution\n**Type:** {evo_type}\n**Reason:** {evo_reason}\n"

    content = f"""---
title: "{item.get('title', 'Untitled')}"
date: {today}
url: "{source_url}"
tags: {item.get('tags', [])}
written_to: "{item.get('suggested_page', 'general')}"
evolution_type: "{(evolution or {}).get('evolution_type', 'extends')}"
deep_research: {bool(lenses)}
---

# {item.get('title', 'Untitled')}

**URL:** {source_url}
**Date ingested:** {today}{clip}

## Summary
{chr(10).join(f"- {b}" for b in item.get('summary', []))}

## Key Concepts
{chr(10).join(f"- {c}" for c in item.get('key_concepts', []))}

## Wikilinks
{", ".join(f"[[{w}]]" for w in item.get('suggested_wikilinks', []))}{evo_section}{deep_section}{speech_section}
"""
    _atomic_write(source_path, content)


# ── public utilities ──────────────────────────────────────────────────────────

def fix_page_wikilinks(page_name: str) -> int:
    """Normalize all wikilinks in a concept page to kebab-case in-place."""
    vault = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault"))
    page_path = vault / "_wiki" / "concepts" / f"{page_name}.md"
    if not page_path.exists():
        return 0
    content = page_path.read_text(encoding="utf-8")
    original = content

    def _normalize(m: re.Match) -> str:
        return f"[[{_wikilink_to_kebab(m.group(1))}]]"

    content, n = re.subn(r"\[\[([^\]]+)\]\]", _normalize, content)
    if content != original:
        _atomic_write(page_path, content)
    return n


# ── utilities ─────────────────────────────────────────────────────────────────

def _strip_frontmatter(content: str) -> str:
    if not content.startswith("---"):
        return content
    end = content.find("---", 3)
    if end == -1:
        return content
    return content[end + 3:].strip()


def _wikilink_to_kebab(text: str) -> str:
    return identity.resolve_slug(text)


def _distill_insight(bullets: list) -> str:
    if not bullets:
        return ""
    raw = bullets[-1]
    for opener in ("I learned that ", "This shows that ", "I learned ", "This shows "):
        if raw.startswith(opener):
            raw = raw[len(opener):]
            raw = raw[0].upper() + raw[1:]
            break
    return raw


def _atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(content, encoding="utf-8")
    tmp.rename(path)
    try:
        import subprocess
        subprocess.run(["xattr", "-c", str(path)], capture_output=True)
    except Exception:
        pass


def _slug(text: str) -> str:
    return identity.slugify(text)


def _write_lecture_archive(item: dict, vault: Path) -> None:
    """Write a browsable lecture record to _wiki/lectures/YYYY-MM-DD-slug.md."""
    lectures_dir = vault / "_wiki" / "lectures"
    lectures_dir.mkdir(parents=True, exist_ok=True)

    today = datetime.now().strftime("%Y-%m-%d")
    slug = _slug(item.get("title", "lecture"))
    path = lectures_dir / f"{today}-{slug}.md"

    # Don't overwrite if we already archived this one today
    if path.exists():
        return

    title = item.get("title", "Lecture Note")
    tags = item.get("tags", [])
    tags_str = json.dumps(tags)
    page_ref = item.get("suggested_page", "")
    user_notes = item.get("user_notes", "").strip()
    summary = item.get("summary", [])
    key_concepts = item.get("key_concepts", [])
    diagram = item.get("diagram", "").strip()

    user_notes_block = (
        f"\n> **Your understanding**\n> {user_notes}\n"
        if user_notes else ""
    )

    summary_block = "\n".join(f"- {b}" for b in summary) if summary else ""
    concepts_block = "\n".join(
        f"- [[{c}]]" for c in key_concepts
    ) if key_concepts else ""
    diagram_block = (
        f"\n## Diagram\n\n```mermaid\n{diagram}\n```\n"
        if diagram else ""
    )
    page_link = f"\n→ Concept page: [[{page_ref}]]\n" if page_ref else ""

    content = (
        f"---\n"
        f'title: "{title}"\n'
        f"date: {today}\n"
        f"tags: {tags_str}\n"
        f"source_type: lecture\n"
        f'concept_page: "{page_ref}"\n'
        f"---\n\n"
        f"# {title}\n"
        f"{page_link}"
        f"{user_notes_block}\n"
        f"## Summary\n\n{summary_block}\n\n"
        f"## Key Concepts\n\n{concepts_block}\n"
        f"{diagram_block}"
    )

    _atomic_write(path, content)


def _parse_frontmatter(content: str) -> dict:
    meta: dict = {}
    if not content.startswith("---"):
        return meta
    end = content.find("---", 3)
    if end == -1:
        return meta
    fm = content[3:end]
    for line in fm.splitlines():
        if ":" not in line:
            continue
        key, _, val = line.partition(":")
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if val.startswith("[") and val.endswith("]"):
            val = [v.strip().strip('"').strip("'") for v in val[1:-1].split(",") if v.strip()]
        meta[key] = val
    return meta
