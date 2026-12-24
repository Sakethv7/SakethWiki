# Daily Revision — Architecture

## Plain summary

| | Before | Change | Fixes |
|---|---|---|---|
| Interview tab | You type a question and get an answer from your wiki, with optional grading. Used once, ever. | Replaced by a **Revise** tab: about 5 questions a day about pages you captured this week, weeks ago, and months ago. You recall, reveal the answer, and mark it "knew it", "shaky" or "forgot". | Captured pages get revisited on a schedule, instead of being saved and never read. |
| Topic of the day | Nothing. | One page a day, favouring weak or long-unread pages, at the top of the Dashboard with a "Deep dive" button. | A daily nudge to go deeper on one thing. |
| Reaching you | You had to open the app. | A Mac notification each morning: "Topic of the day: X · 5 revision questions ready". Clicking it opens the Revise tab. | Revision happens even on days you wouldn't have opened the app. |

## Purpose

SakethWiki's loop is capture → understand → recall. The dashboard shows the
recall half is weak: 73 approvals against 18 page reads in 30 days. This
change adds **scheduled recall**: the wiki picks what to revisit, asks you
about it, and adjusts based on how well you remembered.

It replaces Interview rather than adding a tab. Interview answered questions
you typed; revision asks you questions. That is the one useful idea Interview
had (testing yourself from memory), turned into a daily habit.

## Terms

- **Active recall.** Answering from memory before seeing the answer. It builds
  memory far better than rereading. This is why each item hides its answer
  until you've tried.
- **Spaced repetition.** Revisiting something after growing gaps: soon if you
  forgot it, later if you knew it. Here it is kept deliberately simple: the
  next date depends only on your last rating (see logic_flow.md).
- **Bucket.** Which age group a page falls in by its `date:` (first-captured)
  frontmatter: *this week* (≤ 7 days), *weeks ago* (8–45 days), *months ago*
  (≥ 46 days). The buckets are contiguous, so every page belongs to one. Mixing
  buckets means you revisit old knowledge, not only what's fresh. On the vault
  as of 2026-09-29: 14 / 53 / 143 eligible pages.
- **Daily set.** The questions for one calendar day. It is picked with a random
  generator seeded by the date. **Seeded** means the same input always gives
  the same output: the set changes every day but stays the same all day, and
  reopening the app doesn't reshuffle it.
- **Question bank.** Up to 3 question-and-answer pairs per page, written once by
  an LLM from that page and cached. Regenerated only when the page's content
  changes.

## Complexity tier

**Single-process web app plus the existing native wrapper.** No new service,
queue or database. New state is two small files in `_wiki/meta/`. The morning
timer lives in the Mac app, which already stays running after its window
closes. This is the smallest shape that can post a clickable Mac notification;
see ADR-2 for why the backend can't do it.

## Components

| Component | File | Change |
|---|---|---|
| Revision logic | `backend/revision.py` (new) | Bucketing, the seeded daily pick, topic of the day, spacing, question bank. Pure functions plus two small JSON files. |
| API | `backend/main.py` | `GET /revision/today`, `POST /revision/rate`. Remove `/interview` and its verifier and grader. |
| LLM task | `revision_questions` | New task name, routed like any other (default Gemini 2.5 Flash). |
| Frontend | `frontend/src/App.jsx` | `ReviseTab` replaces `InterviewTab`. Topic-of-the-day card on the Dashboard. Open the Revise tab when the URL hash is `#revise`. |
| Mac app | `macapp/main.swift` | Ask for notification permission once. A timer checks each morning, fetches today's summary and posts a notification. A click shows the window on `#revise`. |

## Data flow

```mermaid
flowchart TD
  subgraph Mac app
    T[morning timer 8:30] --> F[GET /revision/today?summary=1]
    F --> N[post notification]
    N -->|click| W[show window at #revise]
  end
  subgraph Backend
    RT[GET /revision/today] --> P[pick daily set\nseeded by date]
    P --> B[question bank\nrevision-questions.json]
    B -->|missing or stale| L[LLM: revision_questions\n~$0.0004 per page, once]
    RR[POST /revision/rate] --> LOG[revision-log.jsonl]
    LOG --> P
  end
  W --> RT
  F --> RT
```

*Caption: the Mac app only schedules and notifies. All choices about what to
revise happen in the backend. The LLM runs only when a picked page has no
cached questions, or its content changed.*

## What the daily set looks like

```
Revise · Tue 30 Sep                         3 of 5 done
┌─────────────────────────────────────────────────────┐
│ a few months ago · kv-cache                           │
│ Why does the KV-cache make decoding memory-bound       │
│ rather than compute-bound?                             │
│                                  [ Show answer ]       │
└─────────────────────────────────────────────────────┘
   after reveal:  answer (from your page) · open page
                  [ Forgot ]  [ Shaky ]  [ Knew it ]
```

*Caption: one card at a time. The answer is hidden until you ask for it, and
your rating decides when the page comes back.*

## Cost

The question bank is filled lazily: only pages that are actually picked get
questions. About 5 pages a day at about $0.0004 each (Gemini 2.5 Flash, one
page in, about 300 tokens out) is about $0.002 a day. Covering the whole vault
would cost about $0.10 once. Questions are reused until the page changes.

## What stays the same

- Chat is untouched.
- The Markdown vault is not written by this feature. Ratings and questions go
  to `_wiki/meta/`, not into pages.
- Read logging: opening a page from a revision card logs a read the normal way,
  through Browse.

## Out of scope

- Grading free-text answers with an LLM. You rate yourself (see ADR-3).
- Notifications on phone or email.
- A full spaced-repetition algorithm such as SM-2 (see ADR-4).

## Open questions

1. **Can an ad-hoc-signed app post notifications?** The Mac app is signed with
   `codesign --sign -`. macOS allows local notifications for such apps in most
   cases, but the permission prompt and delivery must be checked on this
   machine before anything else is built. If it fails, the fallback is
   `osascript -e 'display notification'` from the backend. That works
   unsigned, but it shows as coming from "Script Editor" and clicking it
   won't open SakethWiki.
2. **Notification time.** 8:30 local is a placeholder. What time do you want?
3. **The "questions asked" tile** counts chat plus interview questions. Once
   Interview is gone, should the dashboard show "revised" (ratings in 30 days)
   as its own tile, or add it to that count?
4. **If the app isn't running at 8:30,** should it notify on the next launch
   that day (this plan), or skip that day?
5. **Pages with little content.** Stubs with no summary and one short section
   make poor questions. This plan skips pages under 400 characters of body.
   Is that threshold right?

## Build notes (2026-09-29)

- **Answered with defaults:** notify at 08:30; if the app wasn't running then,
  notify on the next launch that day; skip pages under 400 characters; the
  dashboard shows "revised" as a fifth tile, separate from chat questions.
- **Gemini 2.5 Flash reasoning eats `max_tokens`.** At 800, every first call
  came back as 29–152 visible tokens of cut-off JSON. `max_tokens` is 3000;
  measured cost is about $0.0007 per page.
- **Set stability bug, fixed before release.** Rating a card excluded that
  page as "rated recently" and reshuffled today's set. Only ratings from
  before today now affect the pick. A test covers it.
- **Retry storm guard.** A page whose question generation fails isn't retried
  for 10 minutes, even though the UI polls every 3 s.
- **The `#revise` link is cleared** after the frontend handles it, so the next
  day's notification (same hash) still switches tabs.
- `/queue-gap` and its `GapQueueRequest` were removed with Interview; nothing
  else used them.
- Pre-existing dead code noticed, not touched: `FocusHomeCard` and
  `FOCUS_PRIMARY_TABS` / `FOCUS_SECONDARY_TABS` in `App.jsx` are unused.

# Part 2: Slack reminder

Status: built on 2026-12-24. The timer was installed and Slack accepted the first message on 2026-12-24.

## Visual Level

```mermaid
flowchart TD
    A[Start the script every 15 minutes] --> B{Is it after 8:30 and nothing sent today?}
    B -- no --> Z[Stop]
    B -- yes --> C[Pick today's topic and pages]
    C --> D[Read or write one question for each page]
    D --> E{Is there at least 1 question?}
    E -- no --> R[Warn on the Mac and try again later]
    E -- yes --> F[Post the message to Slack]
    F --> G{Did Slack accept it?}
    G -- no --> R
    G -- yes --> H[Record that today is sent]
    classDef old fill:#e5e7eb,stroke:#6b7280,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef fail fill:#fecaca,stroke:#b91c1c,color:#000;
    class C,D old;
    class A,B,F,G,H,Z new;
    class E,R fail;
```

A small script on your Mac sends the day's questions to Slack, and the app does not need to run. Grey steps exist today, blue steps are new, and red steps handle failure.

## Plain summary

| | Before | Change | Fixes |
|---|---|---|---|
| Where the reminder shows | On the Mac only. | A Slack message, so your phone shows it. | You can recall away from the Mac. |
| What must run | The SakethWiki app. On 2026-12-24 I found no app process. | A scheduled script that starts by itself. | A closed app no longer stops the reminder. |
| What it says | Topic title and a count. | Topic, the reason for it, and up to 5 questions. No answers. | You can start to recall before you open anything. |

This part replaces the line "Notifications on phone or email" under "Out of scope" above.

## Terms

- **Incoming webhook.** A private web address that Slack gives you. A program sends text to it, and Slack posts the text in one channel. Anyone who has the address can post there, so it is a secret.
- **launchd.** The part of macOS that starts programs on a schedule. Your night job already uses it.
- **State file.** A small file that records the last day a message was sent. It prevents a second message.

## Complexity tier

**Single script with a system timer.** There is no server, queue or database. The script reuses the functions in `revision.py`. A larger design, such as a hosted bot that takes ratings from the phone, is not justified before you know that you read the message.

## Components

| Component | File | Change |
|---|---|---|
| Reminder script | `backend/reminder.py` (new) | Builds the message, sends it, keeps the state file, installs its own timer. |
| Revision logic | `backend/revision.py` | One small function that picks the question of the day, so the app and the script agree. |
| Timer | `~/Library/LaunchAgents/com.saketh.sakethwiki.reminder.plist` (new) | Starts the script every 15 minutes. |
| Secret | `.env`, `.env.example` | `SLACK_WEBHOOK_URL`. You add the value yourself. |
| State | `_wiki/meta/slack-reminder.json` (new) | The last sent day and the last warned day. |

The API, the frontend and the Mac app do not change.

## What leaves your Mac

Page titles and question text go to Slack. Slack stores them. Some questions can come from work notes or private notes, and this design does not filter them. Answers and page text are not sent. The LLM calls are the same as the app makes today.

## Limits

- A sleeping or shut-down Mac sends nothing. The message goes out after it wakes.
- You read on the phone, but you rate on the Mac. Without a rating, the spacing does not learn.
- If new pages arrive during the day, the app can show a set that differs from the message.

## Open questions

1. **E2 in `docs/evolution.md` speaks against this.** It says that the wiki must bring new information before reminders are useful. The night job now adds pages, so the reminder may work better than before. This is a guess.
2. **The Mac notification.** If the app runs, you get the Slack message and the Mac notification. I propose to keep both for the trial.
3. **The send time.** I propose 8:30, the same as today. Which time do you want?
4. **Private pages.** Do you want to keep some folders out of Slack?
5. **The frozen set.** A frozen daily set would stop the difference between message and app. I propose to leave it out of the first version.

## How we judge it

Count the days with a rating or a page read in the first 14 days with a message. If the count is less than 4, change the content or remove the reminder. The limit of 4 is a guess, taken from ADR 5 of the saved-posts design.

## Build notes (2026-12-24)

- **Answered:** send at 8:30, keep the Mac notification, filter no folders.
- **Gemini gave HTTP 402 in the first dry run.** The account had no prepaid credit, so all 5 questions failed. A second dry run used `claude-haiku-5-5` for that run only and made all 5 questions.
- **First send:** the launchd timer ran and Slack accepted the message at 12:35.
- **Not tested:** the phone push and a scheduled send on a later day.
