"""
Send the day's revision questions to Slack. Answers are never sent.

A launchd job starts --send every 15 minutes, and one message goes out each day
after 08:30. See docs/daily-revision/ (Part 2).

  backend/venv/bin/python backend/reminder.py --dry-run   # print, send nothing
  backend/venv/bin/python backend/reminder.py --setup     # install the timer
  backend/venv/bin/python backend/reminder.py --remove    # remove the timer
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import plistlib
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path
from typing import Optional

import httpx

import revision
import wiki_writer  # noqa: F401  (importing it loads .env)

# httpx logs each request address at INFO level, and this address is a secret.
logging.getLogger("httpx").setLevel(logging.WARNING)

SEND_AFTER = (8, 30)
WEBHOOK_KEY = "SLACK_WEBHOOK_URL"
AGENT = "com.saketh.sakethwiki.reminder"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{AGENT}.plist"


def should_send(now: datetime, state: dict) -> bool:
    return (now.hour, now.minute) >= SEND_AFTER and state.get("sent") != now.date().isoformat()


def _escape(text: str) -> str:
    """One line, with no Slack mention or link syntax."""
    return " ".join(text.split()).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def build_message(day: date, topic: Optional[dict], items: list[dict]) -> str:
    lines = [f"Revise · {day.strftime('%a %d %b')}"]
    if topic:
        lines.append(f"*Topic of the day: {_escape(topic['title'])}* ({_escape(topic['why'])})")
    for number, item in enumerate(items, 1):
        lines.append(f"{number}. _{_escape(item['title'])}_: {_escape(item['question'])}")
    lines.append("Answers are in the Revise tab.")
    return "\n\n".join(lines)


def todays_message(day: date) -> Optional[str]:
    """None when no page has a question."""
    pages = revision.load_pages(day)
    picks = revision.pick_daily_set(day, pages, revision.read_log())
    topic = revision.topic_of_the_day(day, pages, exclude={p["page"].slug for p in picks})
    items = []
    for pick in picks:
        page = pick["page"]
        try:
            questions = revision.questions_for(page.slug)
        except Exception as exc:
            print(f"no question for {page.slug}: {type(exc).__name__}")
            continue
        question = revision.question_of_the_day(day, page.slug, questions)["question"]
        items.append({"title": page.title, "question": question})
    return build_message(day, topic, items) if items else None


def post(url: str, text: str) -> str:
    """'sent', 'retry' or 'refused'. Never prints the address."""
    try:
        status = httpx.post(url, json={"text": text}, timeout=10).status_code
    except (httpx.InvalidURL, httpx.UnsupportedProtocol):
        print("Slack: the webhook address is not valid")
        return "refused"
    except httpx.HTTPError as exc:
        print(f"Slack: {type(exc).__name__}")
        return "retry"
    if status == 200:
        return "sent"
    print(f"Slack: HTTP {status}")
    return "retry" if status == 429 or status >= 500 else "refused"


def _state_file() -> Path:
    return revision._meta_dir() / "slack-reminder.json"


def _read_state() -> dict:
    try:
        return json.loads(_state_file().read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def _write_state(state: dict) -> None:
    _state_file().parent.mkdir(parents=True, exist_ok=True)
    _state_file().write_text(json.dumps(state), encoding="utf-8")


def _notify(text: str) -> None:
    script = 'on run a\ndisplay notification (item 1 of a) with title "SakethWiki"\nend run'
    subprocess.run(["osascript", "-e", script, text], capture_output=True)


def _warn(state: dict, today: str, text: str) -> int:
    print(text)
    if state.get("warned") != today:
        _notify(text)
        _write_state({**state, "warned": today})
    return 1


def send(now: datetime) -> int:
    state = _read_state()
    if not should_send(now, state):
        return 0
    today = now.date().isoformat()
    url = os.environ.get(WEBHOOK_KEY, "")
    if not url:
        return _warn(state, today, f"Slack reminder: {WEBHOOK_KEY} is empty in .env.")
    message = todays_message(now.date())
    if not message:
        return _warn(state, today, "Slack reminder: no revision question could be made.")
    result = post(url, message)
    if result == "refused":
        return _warn(state, today, "Slack reminder: Slack refused the message. Check the webhook.")
    if result == "retry":
        return 1
    _write_state({**state, "sent": today})
    print(now.isoformat(timespec="seconds"), "sent")
    return 0


def _launchctl(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["launchctl", *args], capture_output=True)


def setup() -> None:
    log = str(Path.home() / "Library" / "Logs" / "sakethwiki-reminder.log")
    PLIST.write_bytes(plistlib.dumps({
        "Label": AGENT,
        "ProgramArguments": [sys.executable, str(Path(__file__).resolve()), "--send"],
        "StartInterval": 900,   # a start missed during sleep happens on wake
        "RunAtLoad": True,
        "StandardOutPath": log,
        "StandardErrorPath": log,
    }))
    _launchctl("bootout", f"gui/{os.getuid()}/{AGENT}")
    _launchctl("bootstrap", f"gui/{os.getuid()}", str(PLIST)).check_returncode()
    print("The reminder is installed.")


def remove() -> None:
    _launchctl("bootout", f"gui/{os.getuid()}/{AGENT}")
    PLIST.unlink(missing_ok=True)
    print("The reminder is removed.")


def main() -> int:
    ap = argparse.ArgumentParser(description="Send the day's revision questions to Slack.")
    mode = ap.add_mutually_exclusive_group(required=True)
    for name in ("send", "dry-run", "setup", "remove"):
        mode.add_argument(f"--{name}", action="store_true")
    args = ap.parse_args()
    if args.send:
        return send(datetime.now())
    if args.dry_run:
        message = todays_message(date.today())
        print(message or "No revision question could be made.")
        return 0 if message else 1
    setup() if args.setup else remove()
    return 0


if __name__ == "__main__":
    sys.exit(main())
