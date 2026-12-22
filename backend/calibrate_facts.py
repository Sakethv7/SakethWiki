"""
Measure the fact check on claims with known answers.

  backend/venv/bin/python backend/calibrate_facts.py                     # the models in use
  backend/venv/bin/python backend/calibrate_facts.py claude-sonnet-5-6   # one model for all judging

Gate (ADR 11): no wrong correction, and at least 8 of 10 false claims caught.
One run uses about 90 Tavily credits of the 1,000 free ones each month, and about 100 Claude calls.
"""
import json
import os
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

CASES = Path(__file__).resolve().parents[1] / "docs" / "fact-check" / "cases.json"
GOOD = {
    "true": {"save"}, "false": {"leave_out"}, "view": {"save_as_view"},
    "wiki_wrong": {"correct_wiki"}, "post_wrong": {"leave_out"}, "both_right": {"save_both"},
}


def main() -> int:
    import wiki_writer  # noqa: F401  loads .env; must come before VAULT_PATH changes
    vault = Path(tempfile.mkdtemp(prefix="facts-"))
    (vault / "_wiki" / "meta").mkdir(parents=True)
    os.environ["VAULT_PATH"] = str(vault)   # keeps the call log of the test out of the wiki
    import fact_check
    if len(sys.argv) > 1:
        fact_check.CLAIM_MODEL = fact_check.CONFLICT_MODEL = sys.argv[1]
    # The price table in llm_client.py has the price of Haiku 4.5 for every Haiku.
    os.environ.setdefault("LLM_PRICE_ANTHROPIC_CLAUDE_HAIKU_5_5_INPUT_PER_1M", "0.10")
    os.environ.setdefault("LLM_PRICE_ANTHROPIC_CLAUDE_HAIKU_5_5_OUTPUT_PER_1M", "0.50")
    cases = json.loads(CASES.read_text(encoding="utf-8"))["cases"]

    def run(case):
        try:
            plan = fact_check.sort_claims([case["post"]], "")[0]
            return case, plan, fact_check.check_claim(case["post"], plan, case["wiki"])
        except Exception as e:
            return case, {}, {"action": f"error {type(e).__name__}", "source_url": "", "quote": str(e)[:80], "post": "", "wiki": "", "why_different": ""}
    with ThreadPoolExecutor(max_workers=10) as pool:
        rows = list(pool.map(run, cases))
    for case, plan, r in rows:
        if r["action"] not in GOOD[case["group"]]:
            print(f"{case['id']:<13} {r['action']:<16} post={r['post']} wiki={r['wiki']} why={r['why_different']} sites={plan.get('sites')}\n{'':14}{case['post'][:90]}\n{'':14}{r['source_url'][:90]} | {r['quote'][:110]}")
    print()
    for group in GOOD:
        print(f"{group:<11}", dict(Counter(r["action"] for c, _, r in rows if c["group"] == group)))
    wrong = [c["id"] for c, _, r in rows if r["action"] == "correct_wiki" and c["group"] != "wiki_wrong"]
    caught = sum(r["action"] == "leave_out" for c, _, r in rows if c["group"] == "false")
    log = vault / "_wiki" / "meta" / "llm_call_logs.jsonl"
    costs = Counter()
    for line in log.read_text(encoding="utf-8").splitlines():
        call = json.loads(line)
        costs[call["effective_model"]] += call.get("cost_usd") or 0
    print("wrong corrections:", wrong, "| false claims caught:", caught, "of 10 | cost USD:", {k: round(v, 3) for k, v in costs.items()})
    return 0 if not wrong and caught >= 8 else 1


if __name__ == "__main__":
    sys.exit(main())
