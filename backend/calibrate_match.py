"""
Measure page matching: word overlap (pick_target) against the model (pick_page).

  backend/venv/bin/python backend/calibrate_match.py   # about 45 Haiku calls

Belongs on a page: each page built from 2 or more sources is rewound to before
its last source, and that source is the clip. Belongs on no page: the
"distinct" pairs in calibration_pairs.json, with their own pages hidden.
Works on a temp copy of the vault.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

PAIRS = Path(__file__).resolve().parents[1] / "docs" / "capture-conflict-review" / "calibration_pairs.json"
FOLDERS = ("cs", "science", "humanities")
SECTION = re.compile(r"^## \[(.+?)\]\(.*?\) · \d{4}-\d\d-\d\d\s*$", re.M)


def page_dated(slug: str) -> bool:
    return bool(re.match(r"\d{4}-\d\d-\d\d-", slug))


def rewind(text: str) -> tuple[str, dict] | None:
    """(page before its last source, that source as a clip), or None for a one-source page."""
    heads = list(SECTION.finditer(text))
    if len(heads) < 2:
        return None
    last = heads[-1]
    claims = re.findall(r"^- (.+)$", text[last.end():], re.M)[:5]
    if not claims:
        return None
    before = re.sub(r"(?m)^> .*\n?", "", text[:last.start()])   # the understanding block already reflects the last source
    return before, {"title": last.group(1), "summary": claims, "suggested_page": ""}


def main() -> None:
    real = Path(os.environ.get("VAULT_PATH", "/Users/sakethv7/SakethVault")) / "_wiki"
    negatives = [p for p in json.loads(PAIRS.read_text(encoding="utf-8"))["pairs"] if p["label"] == "distinct"]
    hidden = {slug for p in negatives for slug in p.get("hide_pages", [])}
    tmp = Path(tempfile.mkdtemp(prefix="match-vault-"))
    cases = []
    try:
        for folder in FOLDERS:
            (tmp / "_wiki" / folder).mkdir(parents=True)
            for md in (real / folder).glob("*.md"):
                if md.stem in hidden:
                    continue
                text = md.read_text(encoding="utf-8")
                rewound = rewind(text)
                if rewound and not page_dated(md.stem):
                    text = rewound[0]
                    cases.append((md.stem, rewound[1]))
                (tmp / "_wiki" / folder / md.name).write_text(text, encoding="utf-8")
        (tmp / "_wiki" / "meta").mkdir()
        shutil.copy2(real / "meta" / "aliases.json", tmp / "_wiki" / "meta")
        cases += [(None, {"title": p["clip_title"], "summary": p["clip_claims"], "suggested_page": p["suggested_page"]})
                  for p in negatives]

        import wiki_writer  # noqa: F401  loads .env; must come before VAULT_PATH changes
        os.environ["VAULT_PATH"] = str(tmp)
        import capture_compare
        import memory_store
        import page_match
        memory_store.initialize()
        memory_store.sync_index()

        def run(case):
            want, clip = case
            listed = [p["slug"] for p in page_match.candidates(clip)]
            try:
                picked = page_match.pick_page(clip)
            except Exception as e:
                return want, clip["title"], capture_compare.pick_target(clip)[0], f"ERROR {e}"[:80], want in listed, "unknown"
            band = capture_compare.build_report(clip, pick=lambda _: picked)["band"]
            return want, clip["title"], capture_compare.pick_target(clip)[0], picked[0], want in listed, band
        with ThreadPoolExecutor(max_workers=6) as pool:
            rows = list(pool.map(run, cases))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    def outcome(want, got):
        if str(got).startswith("ERROR"):
            return "failed"
        return "right" if got == want else ("missed" if got is None else "wrong page")

    for want, title, old, new, listed, band in rows:
        if new != want:
            print(f"{outcome(want, new):<11} band={band} want={want} got={new} listed={listed}  <{title[:60]}>")
    for name, group in (("belongs on a page", [r for r in rows if r[0]]), ("belongs on no page", [r for r in rows if not r[0]])):
        print(f"\n{name}: {len(group)}")
        print("  word overlap:", dict(Counter(outcome(r[0], r[2]) for r in group)))
        print("  model:       ", dict(Counter(outcome(r[0], r[3]) for r in group)))
        print("  band after the compare step:", dict(Counter(r[5] for r in group)))
    print("\nright page was among the candidates:", sum(r[4] for r in rows if r[0]), "of", sum(1 for r in rows if r[0]))


if __name__ == "__main__":
    main()
