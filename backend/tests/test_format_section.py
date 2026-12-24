import sys
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import wiki_writer


@pytest.fixture(autouse=True)
def isolated_vault(monkeypatch, tmp_path):
    # Wikilinks resolve through the vault's alias file; keep the real vault out of it.
    monkeypatch.setenv("VAULT_PATH", str(tmp_path))


def test_minimal_item():
    section = wiki_writer._format_section({})
    today = datetime.now().strftime("%Y-%m-%d")

    assert section.startswith(f"## [Untitled]() · {today}\n\n")
    assert "Related:" not in section
    assert "**Links:**" not in section
    assert "```mermaid" not in section
    assert section.endswith("\n---")


def test_full_item():
    item = {
        "url": "https://example.com/a",
        "title": "Backpressure",
        "summary": ["Queues need limits — or memory grows without bound", "I learned that slow consumers push back"],
        "suggested_wikilinks": ["Queue Theory", "Agent"],
        "references": ["https://example.com/ref", "not-a-url", ""],
        "diagram": "  graph TD; A-->B  ",
    }

    section = wiki_writer._format_section(item)

    assert section.startswith("## [Backpressure](https://example.com/a) · ")
    assert "- Queues need limits — or memory grows without bound\n- I learned that slow consumers push back" in section
    # With no named bullet, the key insight is the last one with the "I learned that" opener stripped.
    assert "**Key insight:** Slow consumers push back" in section
    # Wikilinks are kebab-cased and alias-resolved.
    assert "Related: [[queue-theory]], [[agents]]" in section
    # Only http references are linked.
    assert "**Links:** [↗](https://example.com/ref)\n" in section
    assert "\n```mermaid\ngraph TD; A-->B\n```\n" in section


def test_the_named_bullet_is_the_key_insight_with_its_label():
    item = {"summary": ["First. *(unverified)*", "Second.", "Third."], "key_insight": "First."}
    assert "**Key insight:** First. *(unverified)*" in wiki_writer._format_section(item)
    assert "**Key insight:** Third." in wiki_writer._format_section({**item, "key_insight": "A bullet that was dropped."})


def test_a_color_mark_inside_a_diagram_box_moves_out_of_it():
    section = wiki_writer._format_section({"diagram": "flowchart TD\n  A[Post-process:::accent] --> B:::accent"})
    assert "A[Post-process]:::accent --> B:::accent" in section
