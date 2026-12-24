import sys
from datetime import date, datetime
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import reminder

DAY = date(2026, 12, 24)
NOW = datetime(2026, 12, 24, 9, 0)
SECRET = "https://hooks.slack.com/services/T000/B000/SECRETPART"


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    """No Mac notification, no real webhook."""
    warnings = []
    monkeypatch.setattr(reminder, "_notify", warnings.append)
    monkeypatch.setenv("SLACK_WEBHOOK_URL", SECRET)
    return warnings


def reply(monkeypatch, outcome):
    def fake(url, **kwargs):
        if isinstance(outcome, Exception):
            raise outcome
        return httpx.Response(outcome)
    monkeypatch.setattr(reminder.httpx, "post", fake)


def test_sends_once_and_only_after_the_time():
    assert not reminder.should_send(datetime(2026, 12, 24, 8, 29), {})
    assert reminder.should_send(datetime(2026, 12, 24, 8, 30), {})
    assert not reminder.should_send(NOW, {"sent": "2026-12-24"})
    assert reminder.should_send(NOW, {"sent": "2026-12-23"})


def test_message_has_no_slack_syntax_from_page_text():
    text = reminder.build_message(DAY, {"title": "A<B>", "why": "x & y"},
                                  [{"title": "T", "question": "Why <!channel>\nnow?"}])
    assert "<" not in text
    assert "A&lt;B&gt;" in text and "x &amp; y" in text and "&lt;!channel&gt; now?" in text


@pytest.mark.parametrize("outcome,result", [
    (200, "sent"), (429, "retry"), (503, "retry"), (404, "refused"),
    (httpx.ConnectError(f"cannot reach {SECRET}"), "retry"),
    (httpx.UnsupportedProtocol(f"bad address {SECRET}"), "refused"),
])
def test_reply_decides_and_address_is_never_printed(monkeypatch, capsys, outcome, result):
    reply(monkeypatch, outcome)
    assert reminder.post(SECRET, "hi") == result
    assert "SECRETPART" not in capsys.readouterr().out


def test_success_closes_the_day(monkeypatch):
    monkeypatch.setattr(reminder, "todays_message", lambda day: "hi")
    reply(monkeypatch, 200)
    assert reminder.send(NOW) == 0
    assert reminder._read_state()["sent"] == "2026-12-24"


def test_network_error_leaves_the_day_open_without_a_warning(monkeypatch, quiet):
    monkeypatch.setattr(reminder, "todays_message", lambda day: "hi")
    reply(monkeypatch, httpx.ConnectError("down"))
    assert reminder.send(NOW) == 1
    assert "sent" not in reminder._read_state() and not quiet


@pytest.mark.parametrize("webhook,message,status", [("", "hi", 200), (SECRET, None, 200), (SECRET, "hi", 403)])
def test_failures_warn_once_a_day(monkeypatch, quiet, webhook, message, status):
    monkeypatch.setenv("SLACK_WEBHOOK_URL", webhook)
    monkeypatch.setattr(reminder, "todays_message", lambda day: message)
    reply(monkeypatch, status)
    assert reminder.send(NOW) == 1
    assert reminder.send(NOW) == 1
    assert len(quiet) == 1 and "sent" not in reminder._read_state()


def test_a_failed_page_is_left_out_and_no_answer_is_sent(monkeypatch):
    pages = [reminder.revision.PageInfo(slug=s, title=s, folder="cs", created=date(2026, 1, 1),
                                        body_chars=1000, maturity=50, days_since_read=1)
             for s in ("good", "bad", "other")]
    monkeypatch.setattr(reminder.revision, "load_pages", lambda day: pages)

    def questions(slug):
        if slug == "bad":
            raise ValueError("llm down")
        return [{"question": f"Q-{slug}?", "answer": "HIDDEN"}]
    monkeypatch.setattr(reminder.revision, "questions_for", questions)
    text = reminder.todays_message(DAY)
    assert "Q-good?" in text and "Q-other?" in text
    assert "Q-bad" not in text and "HIDDEN" not in text
