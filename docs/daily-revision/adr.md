# Daily Revision — Decisions

## ADR-1: Replace Interview instead of adding a tab

**Context.** Interview has been used once. Chat answers questions better and
is used about 22 times a month. The one thing only Interview did was grade
your own answer, which means recalling from memory.

**Options.**

| Option | Summary |
|---|---|
| A. Keep Interview, add Revise | Two self-test tabs. |
| B. Replace Interview with Revise | One tab. `/interview`, its verifier and grader are removed. |
| C. Put revision inside Chat | No new tab. Harder to make a daily habit. |

**Choice: B.** It keeps the useful idea (recall practice), makes it proactive,
and removes about 250 lines of frontend plus the interview backend path.

**Given up.** Asking an arbitrary question and being graded on it. Chat covers
the asking. Grading is replaced by rating yourself (ADR-3).

## ADR-2: The Mac app schedules and notifies; the backend decides content

**Context.** You chose Mac notifications. Something must fire each morning and
post a notification that opens SakethWiki when clicked.

**Options.**

| Option | Summary |
|---|---|
| A. Backend timer + `osascript display notification` | No Swift changes. The notification shows as "Script Editor", and clicking it opens Script Editor, not SakethWiki. |
| B. Mac app timer + `UNUserNotificationCenter` | Real SakethWiki notifications, and a click opens the Revise tab. Needs notification permission, and depends on the app running. |
| C. A launchd job | Runs even when the app is closed. It is a second moving part to install and debug, and has the same click problem as A. |

**Choice: B.** The notification exists to get you into the Revise tab, so a
click that opens something else defeats it. The app already keeps running
after its window closes, so the timer is usually alive. If the app wasn't
running at the scheduled time, it notifies on the next launch that day.

**Given up.** Mornings when the app isn't running at all get no notification
until you open it. It also depends on ad-hoc signing being enough for
notifications, which must be checked first (architecture open question 1).
Option A stays as the fallback.

## ADR-3: Rate yourself instead of LLM grading

**Context.** Interview graded typed answers with an LLM. Revision could do the same.

**Options.**

| Option | Summary |
|---|---|
| A. Self-rating: Forgot / Shaky / Knew it | One tap. No LLM. |
| B. Type an answer, the LLM grades it | More rigorous. Slower, costs a call per question, and typing 5 answers every morning is a lot to ask. |

**Choice: A.** The habit only survives if it's fast. Recall happens in your
head either way. Seeing the real answer is what tells you whether you had it.

**Given up.** An objective score. You can be generous with yourself. If the
ratings turn out unreliable, B can be added as an optional "check me" button later.

## ADR-4: Three-rating interval table instead of SM-2

**Context.** Real spaced-repetition systems (SM-2, FSRS) track a per-item
"ease" and fit intervals over many reviews.

**Choice.** A fixed table keyed on the last rating: forgot → due in 1 day,
shaky → 3 days, knew it → double the previous interval, starting at 7 and
capped at 60.

**Given up.** Precision. SM-2 adapts better over months. With about 5 items a
day and a couple of hundred pages, the simple table is easy to reason about,
and it can be swapped for SM-2 later without changing the stored ratings.

## ADR-5: LLM-written question bank, cached per page and content hash

**Context.** You chose LLM questions. They could be generated per day, per
page, or for the whole vault at once.

**Options.**

| Option | Summary |
|---|---|
| A. Generate for the whole vault up front | About $0.10 and a few minutes. Ready immediately. Most questions may never be used. |
| B. Generate lazily when a page is first picked | About $0.002/day. The first open of a new day may wait a few seconds. |
| C. Regenerate daily | Fresh wording each day, and a recurring cost. |

**Choice: B,** with generation started in the background as soon as the daily
set is picked, so it is usually ready by the time you click the notification.
The cache key includes a hash of the page content, so edits and merges
regenerate that page's questions.

**Given up.** The very first open of a day can show "preparing questions…" for
a few seconds. Option A removes that, and remains a one-command backfill if you
want it.

## ADR-6: Seeded daily pick with age buckets

**Context.** "Shuffle every day" should not reshuffle on every app open.

**Choice.** A random generator seeded with the date string picks from three
age buckets, after pages that are due from earlier ratings. The same day gives
the same set. A new day gives a new set.

**Given up.** Pure "most-at-risk first" ordering. The buckets guarantee a mix
of old and new pages even when many recent pages are due, which is the point
of revising older knowledge.

## ADR-7: Send the reminder through a Slack incoming webhook

Status: accepted and built, 2026-12-24. Explainer for ADR-7 to ADR-9: [slack-reminder-flow.html](../visuals/slack-reminder-flow.html)

### Visual Level

```mermaid
flowchart TD
    A[Build the message on the Mac] --> B[Post it to the secret Slack address]
    B --> C{Did Slack accept it?}
    C -- yes --> D[Show a push on your phone]
    C -- no --> E[Warn on the Mac]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef fail fill:#fecaca,stroke:#b91c1c,color:#000;
    class B,C,D new;
    class E fail;
```

One web request delivers the message. Blue is new and red is the failure path.

**Context.** You asked for Slack, iMessage or something easier. The reminder must reach your phone.

**Options.**

| Option | Summary |
|---|---|
| A. Slack incoming webhook | One web request. One secret. Needs a Slack workspace and the phone app. |
| B. iMessage to yourself | No new app. A script must control Messages. A message to your own number may give no alert. This is not tested. |
| C. ntfy | A free push app with no account. Anyone who knows the topic name can read it. |
| D. A Slack bot | Can take ratings from the phone. Needs a server that is always on. |

**Choice: A.** It is the smallest option that gives a phone push.

**Consequences.** Set the channel to notify for all messages. Without that, Slack may show no push. You check this in the setup test.

**Given up.** You cannot rate or reveal answers in Slack. Slack stores your page titles and questions. If the address leaks, another person can post in your channel. You then delete the webhook in Slack and make a new one.

## ADR-8: A launchd script sends it, not the app and not GitHub

Status: accepted and built, 2026-12-24. Explainer: [slack-reminder-flow.html](../visuals/slack-reminder-flow.html)

### Visual Level

```mermaid
flowchart TD
    A[Start the script from the Mac timer] --> B{Is today already sent?}
    B -- yes --> C[Stop]
    B -- no --> D[Send the message]
    D --> E{Did it arrive?}
    E -- yes --> F[Record today as sent]
    E -- no --> G[Try again in 15 minutes]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef fail fill:#fecaca,stroke:#b91c1c,color:#000;
    class A,B,C,D,F new;
    class E,G fail;
```

The Mac timer replaces the timer inside the app. Blue is new and red is the failure path.

**Context.** ADR-2 put the timer in the Mac app, because a click must open the app. A Slack message has no such need. A closed app sends nothing.

**Options.**

| Option | Summary |
|---|---|
| A. Timer in the Mac app | No new timer. Stops when the app is closed. |
| B. launchd script on the Mac | Runs without the app. Stops when the Mac sleeps. |
| C. The GitHub night job | Runs with the Mac off. The job started 7 hours late on its first night (E21). It has no rating log, and its wiki copy can be old. |

**Choice: B.** The script starts every 15 minutes and sends once after 8:30. A missed morning is caught at wake. The same rule retries a network error with no extra code.

**Given up.** No message while the Mac sleeps. One more launchd job to install and to remove. ADR-2 stays in force for the Mac notification.

## ADR-9: Send the questions without the answers

Status: accepted and built, 2026-12-24. Explainer: [slack-reminder-flow.html](../visuals/slack-reminder-flow.html)

### Visual Level

```mermaid
flowchart TD
    A[Get today's pages] --> B[Get one question for each page]
    B --> C{Does the page have a question?}
    C -- yes --> D[Add the title and the question]
    C -- no --> E[Leave the page out]
    D --> F[Keep the answers on the Mac]
    E --> F
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef fail fill:#fecaca,stroke:#b91c1c,color:#000;
    class D,F new;
    class E fail;
```

The message asks you to recall before you see an answer. Blue is new and red is the failure path.

**Context.** Recall works when you try to answer before you see the answer. A Slack message cannot hide text until you ask for it.

**Options.**

| Option | Summary |
|---|---|
| A. Topic and count only | Small. Gives you nothing to do on the phone. |
| B. Topic and questions | You can recall on the phone. You check the answers on the Mac. |
| C. Questions and answers | You see the answer before you try. |

**Choice: B.**

**Given up.** You cannot check an answer on the phone. Some people lose interest if they cannot check at once.
