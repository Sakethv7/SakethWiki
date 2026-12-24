# Daily Revision — Logic Flow

## 1. Picking the daily set (`revision.pick_daily_set(day)`)

Inputs: every concept page (`slug`, `date:` frontmatter, body length), the
rating log, and `day` (local date).

```
rng      = Random(seed = day.isoformat())
eligible = pages with ≥ 400 chars of body          (stubs make poor questions)
due      = eligible pages whose next_due ≤ day      (from the rating log)
recent   = eligible, age ≤ 7 days,  not rated in the last 2 days
weeks    = eligible, age 8–45 days
months   = eligible, age ≥ 46 days             (contiguous: every page has a bucket)

set  = rng.sample(due, ≤ 2)                         due items first
set += rng.sample(recent − set, 1)
set += rng.sample(weeks  − set, 1)
set += rng.sample(months − set, fill to 5)
if still < 5: fill from any eligible page, via rng
```

`age` = `day − date:`. A page without a `date:` falls back to its file mtime.
All sampling goes through the one seeded `rng`, so the result is the same for
a given day and vault state.

## 2. Topic of the day (`revision.topic_of_the_day(day)`)

```
rng        = Random(seed = "topic:" + day.isoformat())
candidates = eligible pages not in today's set
weight(p)  = (100 − maturity(p)) + min(days_since_read(p), 90)
topic      = rng.choices(candidates, weights)[0]
```

Weak and long-unread pages are more likely, but never certain, so a strong
page can still come up. The "why" line shown with it is built from the
biggest term, e.g. "not read in 74 days" or "maturity 21".

## 3. Question bank (`revision.questions_for(slug)`)

```
content = read page
key     = sha256(content)
bank    = revision-questions.json[slug]
if bank and bank.content_sha == key: return bank.questions
questions = llm_client.complete(task="revision_questions",
                                expect_json=True,
                                required_json_keys=["questions"])
           # 2–3 {question, answer} pairs, grounded only in the page,
           # answers ≤ 3 sentences, questions that test understanding
           # ("why", "when", "trade-off"), not recall of wording
save revision-questions.json[slug] = {content_sha: key, questions, generated_at}
```

Today's item uses question index `rng.randrange(len(questions))` from the
day's seed, so the same page asks a different question on another day.

**Failure:** if the LLM call fails or breaks the JSON contract, that item is
returned with `question: null` and `status: "unavailable"`. The frontend skips
it, and it is retried next time `/revision/today` is called. One page never
blocks the rest.

## 4. `GET /revision/today`

```
day    = local today
set    = pick_daily_set(day)
topic  = topic_of_the_day(day)
items  = for each page in set: cached questions if present,
         otherwise status "preparing"
start a background thread that fills missing banks for today's pages
return { date, topic, items, ready: all items have a question }
```

With `?summary=1` (used by the Mac app) it returns only
`{date, topic, item_count}` and skips question details, so the notification
doesn't wait on the LLM.

The frontend polls every 3 s while `ready` is false, the same pattern the
capture queue uses.

## 5. Rating (`POST /revision/rate`)

```
append {ts, day, slug, rating} to revision-log.jsonl
next_due = day + interval(rating, previous interval)
            forgot → 1 day
            shaky  → 3 days
            knew   → previous knew interval × 2 (first time: 7), capped at 60
return { next_due }
```

The last rating per page wins. Its `next_due` feeds the `due` list in step 1.

## 6. The morning notification (Mac app)

```mermaid
sequenceDiagram
  participant App as Mac app (timer every 15 min)
  participant API as FastAPI
  participant NC as Notification Center
  App->>App: now ≥ 08:30 and not notified today?
  App->>API: GET /revision/today?summary=1
  API-->>App: {date, topic, item_count}
  App->>NC: "Topic of the day: {topic} · {n} revision questions ready"
  App->>App: remember notified date (UserDefaults)
  NC-->>App: user clicks
  App->>App: show window, load http://127.0.0.1:5173/#revise
```

*Caption: a coarse timer rather than an exact 8:30 alarm, so a Mac that was
asleep at 8:30 still notifies soon after waking. Remembering the date makes
sure it notifies at most once a day.*

Failure: if the backend is unreachable, the app tries again on the next tick.
It never notifies with empty content.

## 7. Removing Interview

1. Delete `POST /interview`, `_run_verifier`, `_run_grader` and
   `InterviewRequest` from `main.py`.
2. Delete `InterviewTab` and its localStorage helper. The tab entry becomes
   `{ id: "revise", label: "Revise" }`.
3. The Interview section's retrieval helper is shared with Chat, so it is kept.
4. Update the README task list (`INTERVIEW_VERIFY`, `INTERVIEW_GRADE` → removed;
   `REVISION_QUESTIONS` → added).
5. Old `interview_context` telemetry rows stay in the log. `_recall_stats`
   still counts them for past windows.

# Part 2: Slack reminder

Status: built on 2026-12-24. The timer was installed and Slack accepted the first message on 2026-12-24.

## Visual Level

```mermaid
flowchart TD
    A[Start the script] --> B{Is it after 8:30 and nothing sent today?}
    B -- no --> Z[Stop]
    B -- yes --> C{Is the webhook address set?}
    C -- no --> W[Warn on the Mac once a day]
    C -- yes --> D[Pick pages and get questions]
    D --> E{Is there a question?}
    E -- no --> W
    E -- yes --> F[Post to Slack]
    F --> G{What did Slack answer?}
    G -- accepted --> H[Record today as sent]
    G -- busy or no network --> T[Try again at the next start]
    G -- refused --> W
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef fail fill:#fecaca,stroke:#b91c1c,color:#000;
    class A,B,D,F,H,Z new;
    class C,E,G,T,W fail;
```

Each run either sends the one message of the day or leaves the day open. Blue is new and red handles failure.

## 8. One run of `reminder.py --send`

1. Load `.env`.
2. Read the state file. A missing or damaged file means "nothing sent".
3. Stop if the local time is before 8:30, or if `sent` is today.
4. Stop with a warning if `SLACK_WEBHOOK_URL` is empty.
5. Load the pages and the rating log. Call `pick_daily_set` and `topic_of_the_day`.
6. For each picked page, call `questions_for`. This call waits for the LLM if the page has no saved question. A page that fails is left out.
7. If no page has a question, warn and stop. The day stays open.
8. Build the message and post it.
9. On success, write `sent = today`.

The script does not call `today_view`. That function starts a background thread, and the thread stops when a short script ends.

## 9. Failures

| Event | Result |
|---|---|
| No network, timeout, HTTP 429 or 5xx | The day stays open. The next start tries again. |
| The webhook address is not valid | The same result as the row below. |
| Other HTTP 4xx | A Mac notification once a day. The day stays open. |
| LLM fails for some pages | The message has fewer questions. |
| LLM fails for all pages | A Mac notification once a day. The next start tries again. |
| Vault folder not found | No pages, so the same result as the row above. |
| Slack accepts, but the reply is lost | A second message can arrive. This is rare and harmless. |

The script waits until the next start instead of a retry loop. The timer is already the retry.

## 10. Setup and removal

`--setup` writes the launchd file and loads it. `--remove` unloads it and deletes it. Neither command sends a message. `--dry-run` prints the message and sends nothing.

The setup test is `--send` after 8:30. You confirm that the phone shows a push.
