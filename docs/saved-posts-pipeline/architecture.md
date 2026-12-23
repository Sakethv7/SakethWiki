# Saved Posts Pipeline: Architecture

Status: updated 2026-12-22 after owner feedback. Stage 1 is built. Saving, the ledger and undo of stage 2 are built as commands. The Dashboard list is not. The bookmark part of stage 3 is live. The fact check is live.

## Visual Level

```mermaid
flowchart TD
    A[Save a post on X or LinkedIn] --> B[Collect new saves at night]
    B --> C{Is the post text available?}
    C -- no --> D[List it as waiting for text]
    C -- yes --> E[Extract the useful claims]
    E --> F[Compare claims with the wiki]
    F --> G{Is it safe to save alone?}
    G -- yes --> H[Update the wiki page]
    G -- no, conflict --> I[Hold it and ask you]
    G -- no, nothing new --> J[Skip it and record why]
    H --> K[Write the topic brief for the morning]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,C,G,K new;
    class D,I bad;
```

Uncolored steps exist today, blue steps are new, and red steps wait for you.
Each night a job on GitHub reads your new saves and prepares one topic. Your Mac updates the pages when it wakes. LinkedIn comes later.

## Plain summary

| | Today | After this change |
|---|---|---|
| X saves | You send each link by hand. | The job reads your bookmarks each night. |
| LinkedIn saves | No specific support. | The export gives the list of links. You send the text of the posts that matter. |
| Saving | You approve every clip. | Safe clips save themselves. Only conflicts wait for you. |
| Outside news | None. | Company blogs and tech news appear in the brief. They enter the wiki only if you save them. |
| Topic of the day | A page title and a reason. | A short design review of one topic, with what is new. |
| Learning from you | Reads and questions are logged but do not change the topic. | Saves, questions and taps change the topic score. |

## Purpose

The wiki changes only when you put data in it. So it has nothing new to tell you, and you stopped opening it.
The vault agrees with this: the last logged page read is 2026-10-27, and no revision rating exists.
This change removes the manual step. Your saves become the input, and the wiki becomes the thing that reports to you.

## Terms

- **Batch job.** A program that starts at a set time, does its work, and stops. It is not a server.
- **GitHub Actions.** A GitHub service that runs a program on GitHub's computers, on a schedule.
- **Encryption at rest.** The stored file is unreadable without a key. The repo is public, so all stored data needs this.
- **Ledger.** A file with one row per saved post and its current state. It stops the job from doing the same post twice.
- **Band.** The result of the existing conflict check: `duplicate`, `overlap`, `conflict`, `distinct` or `unknown`.
- **OAuth.** A login method. You approve access once on X, and the job receives a token. The job never sees your password.
- **Topic brief.** One short text about one topic. The job writes it at night and you read it in the morning.

## Complexity tier

**Single-process tool plus one scheduled cloud job.** There is no server and no database.
This is one step above a script on the Mac. The step is needed because the job must run while the Mac is off. The cost is a sync between two computers, and ADR 1 keeps it simple: each file has one writer.

## Build stages

| Stage | Result | State |
|---|---|---|
| 1. X trial | Reads bookmarks and prints what it would save. No page, queue or ledger changes. | Built |
| 2. Apply on the Mac | Ledger, auto-save, Undo, Dashboard list | Built as commands. Dashboard not started |
| 3a. Night job | Workflow, encryption, hourly apply on the Mac | Live since 2026-12-22 |
| 3b. Fact check | Checks the post and the wiki against primary sources (ADR 11) | Live since 2026-12-22 |
| 3c. Whole post | Threads, all points, photos, clip notes and honest summaries (ADR 12 to 15) | Live since 2026-12-23 |
| 3d. Video clips | Speech and frames of clips up to 5 minutes (ADR 16, ADR 17) | Live since 2026-12-23 |
| 3d-2. Late start | The timer moves to 10:37 pm (ADR 20) | Live when merged |
| 3d-3. Start from the Mac | The Mac starts the job when GitHub is late (ADR 18, ADR 19) | On hold |
| 3e. Topic of the day | Blogs, news and brief | Not started |
| 4. Adaptive topics | Score and taps | Not started |
| 5. Phone | Its own design | Not started |

## Components

| Component | File | Stage |
|---|---|---|
| X reader, image reader, rules, trial | `backend/saved_posts.py` (new) | 1 |
| Page matcher and its test | `backend/page_match.py`, `backend/calibrate_match.py` (new) | 1 |
| Ledger and undo | `backend/saved_posts.py` | 2 |
| Page writer: archive before an automatic append, stop if the understanding update fails | `backend/wiki_writer.py` | 2 |
| API and Dashboard | `backend/main.py`, `frontend/src/App.jsx` | 2 |
| Night job | `backend/nightly.py`, `.github/workflows/nightly.yml` (new) | 3 |
| Encrypt, upload, download | `backend/cloud_sync.py` (new) | 3 |
| Fact check and its test | `backend/fact_check.py`, `backend/calibrate_facts.py` (new) | 3b |
| Brief, blogs and news | `backend/topic_brief.py` (new) | 3 |
| Topic score | `backend/topic_score.py` (new) | 4 |

The job reuses the current fetch, extract, compare and write functions. It does not copy them.

## Whole post

### Visual Level

```mermaid
flowchart TD
    A[Bookmark on X] --> B[Collect the thread, photos and clips]
    B --> C{Did it load?}
    C -- no --> D[Try the next night]
    C -- yes --> E[Write one point for each idea]
    E --> F{Are searches left tonight?}
    F -- no --> D
    F -- yes --> G[Check the facts]
    G --> H[Save the points with labels]
    H --> I[Write a summary that says how sure it is]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,G,H old;
    class B,C,E,F,I new;
    class D bad;
```

Grey exists today, blue is new or changed, and red is the failure path. The job reads all that the author posted, and the page says how sure each part is.

This change adds no component and no service. The tier stays the same: a set of single-process scripts. It changes these files:

| File | Change |
|---|---|
| `saved_posts.py` | Reads the thread, up to 8 photos and the clip length. Asks for 1 to 10 points. |
| `main.py` | The extractor accepts another point rule. The default stays the same. |
| `fact_check.py` | Counts the searches of a night. |
| `wiki_writer.py` | Writes careful summaries and the counts line. The table shows all points. |
| `nightly.py` | Sets the search limit and reports posts that wait. |

## Video clips

### Visual Level

```mermaid
flowchart TD
    A[Collect the thread] --> B{Is there a video clip up to 5 minutes?}
    B -- no --> F[Judge the post]
    B -- yes --> C[Download it]
    C --> D[Open it in a process without keys]
    D --> E{Did that work?}
    E -- yes --> G[Add transcript and frames to the post]
    E -- no --> H[Add a note: not watched]
    G --> F
    H --> F
    F --> I[Check the facts and save]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,F,I old;
    class B,C,D,E,G new;
    class H bad;
```

Grey exists today, blue is new or changed, and red is the failure path. One new file turns a clip into text and pictures before the post is judged.

The tier stays the same: a set of single-process scripts, plus one short helper process for each clip. It changes these files:

| File | Change |
|---|---|
| `clips.py` (new) | Opens one video, writes a transcript and up to 12 frames. Holds no keys. |
| `saved_posts.py` | Downloads the clips, starts `clips.py`, and gives the result to the extractor. |
| `wiki_writer.py` | Writes the transcript in the source record. |
| `requirements-clips.txt` (new) | Exact versions of the speech and video packages. |
| `nightly.yml` | Installs these packages. The time limit is 45 minutes. |

## Late night job

On hold since 2026-12-23. ADR 20 moves the timer first.

### Visual Level

```mermaid
flowchart TD
    A[GitHub timer, often hours late] --> C{Are the results of tonight stored?}
    B[Mac, each hour while awake] --> D{Did a run start since 3:17 am?}
    C -- yes --> E[Stop]
    C -- no --> F[Judge the new bookmarks]
    D -- yes --> G[Do nothing]
    D -- no --> H[Ask GitHub to start the job]
    H -- accepted --> F
    H -- refused --> I[Try again in 1 hour]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,F old;
    class C,D,E,G,H new;
    class I bad;
```

Grey exists today, blue is new, and red is the failure path. Two starters exist, and each one checks that the other did not do the work.

**Tier.** It does not change: a single-process tool plus one scheduled cloud job. No new service, file, key or package is needed.

| File | Change |
|---|---|
| `nightly.py` | The hourly job asks for runs since the slot, and starts one if there is none. The cloud job stops if the timer is late and the night is done. |
| `test_nightly.py` | One test for each path, and one that compares the start time with `nightly.yml`. |

The Mac and GitHub still never talk to each other directly. The Mac sends one request to the public API of GitHub through `gh`.

## How the wiki evolves

An overlap does not only add text at the end of a page. `_evolve_page` also rewrites the "Current understanding" block from the old block and the new claims, and it raises the page version.
So each page keeps a current summary at the top and its history below. One weakness exists today: if that model call fails, the block keeps only the new clip and loses the old summary. The night job must hold the post in that case. This part exists today. The new part is that it now receives input every night.

All saved pages also enter the search index. That is what makes your bookmarks queryable in Chat.

## Cost

These are measured means from `llm_call_logs.jsonl` since 2026-09-15.

| Step | Mean cost per post |
|---|---|
| Extract | $0.0073 |
| Compare | $0.0021 |
| Update the understanding block | $0.0018 |
| Read one X bookmark | $0.001 (X price list) |
| Pick the page, 2 calls | $0.008 |
| **Total** | **about $0.02, plus the claim check and extra reads (not measured)** |

At the limit of 15 posts a night, this is about $0.30 a night, or $9 a month, plus the unmeasured part. A post with images costs about $0.007 more (3 calls). Most nights should have fewer posts.
The topic brief is one more call each day. Its cost is not measured yet.

## What we know about safety

I ran `backend/calibrate_compare.py` on 2026-12-22. It has 45 labeled pairs.

| Result | Count |
|---|---|
| Band matches the label | 40 of 45 |
| Conflict found as conflict | 10 of 11 |
| Conflict wrongly called overlap | 1 of 11 |
| Distinct clip wrongly called duplicate | 1 of 15 |
| Distinct clip matched to a wrong page (overlap) | 1 of 15 |

So auto-save will sometimes add a claim that disagrees with a page. The sample is small, and most conflict pairs are constructed. The archive copy and the Undo action exist for this case.

The first trial of stage 1 gave a third warning. I ran it on 5 X posts that are already in the wiki, with the repeat check off. For 3 of 5, the matcher found no close page and proposed a new one, although the wiki has a page that holds that post. So auto-create would slowly fill the wiki with near-duplicate pages. The new matcher of ADR 8 reduces this problem. In its test, "no page found" fell from 7 of 26 to 1 of 26.

Your past decisions give another warning. You rejected 304 of 593 clips. You rejected 173 of the 214 clips that the extractor marked `source_only`. The rules therefore never auto-save a `source_only` clip.
A post that you saved yourself is probably a better signal than a general clip, but this is not tested.

## Out of scope

- **Phone delivery and Slack.** This is the next change. The likely shape is the current web app on your iPhone Home Screen, served by Tailscale over HTTPS, with web push. That needs no App Store app. It must be tested first.
- Ratings and spacing in the Revise tab. They stay as they are.
- Automatic reading of LinkedIn pages. See ADR 3.

## Open questions

1. **X access.** Answered on 2026-12-22: the PIN sign-in token reads bookmarks when the account has credit.
2. **Page matching.** Built and measured, see ADR 8. It still picks a neighboring page in some cases. Is that acceptable with Undo?
3. **Limit.** The plan takes the newest first, 15 each night. Is that right?
4. **Model for the brief.** The plan is Opus for this one daily call and Haiku for the rest. The Opus cost must be measured first.
5. **X history.** The X pages I read give no limit on how far back bookmarks go.
6. **Web search key.** Answered: `TAVILY_API_KEY` works. The night job needs it as a GitHub secret.
12. **Wrong page, no conflict.** The check finds a wiki error only if the page picker chooses the page that holds it. The picker finds the exact page in 13 of 26 test cases. In one rehearsal it made a new page beside a page with a planted error.
13. **Tavily limit.** The free plan gives 1,000 credits a month, and one search uses 2. That is about 500 checked facts. One run of `calibrate_facts.py` uses about 90 credits. The tests used the credits of December 2026. Without credits, a post with a fact waits, and it is lost if 15 newer bookmarks arrive first.
14. **Wrong price in the app.** `llm_client.py` counts every Haiku at $1 and $5 for each million tokens. Haiku 5.5 costs $0.10 and $0.50, so the cost page of the app shows too much.
15. **Pages with no source.** 169 of 250 sections have no link. Should a later job check old pages, or only pages that a new post touches? The plan is the second.
16. **Repeated work.** A post that waits for searches is read again the next night. That costs a few model calls. Is it worth storing the points?
17. **Unstable page choice.** The post about sub-agents went to another page when I judged it again. This is the weak page picker of question 12.
18. **Speed on GitHub.** The speech step is measured only on the Mac. If 15 clips of 5 minutes arrive in one night, is 45 minutes enough? Partly answered on 2026-12-23: the whole job took 73 seconds for 7 posts, with 5 clips of 655 seconds in total. At that speed, 15 clips of 5 minutes need about 9 minutes. That is an estimate.
19. **A sleeping Mac.** ADR 18 does not help if the Mac sleeps all night. If that happens often, should the schedule also move to the evening?
7. **Feed list.** Which company blogs do you want? A start: Anthropic, OpenAI, Netflix, Uber, Databricks. Each feed address must be checked.
8. **LinkedIn export contents.** Deferred with ADR 3.
9. **Images.** A post can hold its content in images. Built, see ADR 8 and ADR 15. Video clips: see ADR 16.
10. **Unstable verdict.** The extractor gives a short post a different verdict on each run. In 4 runs each, 2 of 4 posts changed between save and skip. Fixed by ADR 9.
11. **Image server.** On 2026-12-22 the home router could not find `pbs.twimg.com`. Two image posts wait for it.
