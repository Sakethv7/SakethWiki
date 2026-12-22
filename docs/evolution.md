# Evolution Log

## Visual Level

```mermaid
flowchart TD
    A[E1: scheduled recall will bring you back] --> B{Was it used?}
    B -- no ratings found --> C[E2: the wiki needs new input first]
    C --> D{Can clips save without review?}
    D -- mostly, 1 of 11 conflicts missed --> E[E3: save by rule, with undo]
    E -- 3 of 5 known posts missed their page --> G[E5: fix page matching first]
    C --> F[E4: work at night on GitHub, adapt to your signals]
    G -- 15 real bookmarks --> H[E6: input works, but read images too]
    H --> I[E7: images and page matching work better]
    I --> J[E8: the save or skip answer must become stable]
    J -- judge alone, no list --> K[E9: repeat reads and a source check make saving usable]
    K --> L[E10: the night job passes a rehearsal]
    classDef old fill:#e5e7eb,stroke:#6b7280,color:#000;
    classDef now fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    class A,J old;
    class C,F,G,H,I,K,L now;
```

Grey is a replaced belief, blue is current, and the uncolored E3 step is narrowed. The direction moved from "ask the user questions" to "bring the user something new".

## Rules for this log

- Append only. Change only the status line of an old entry.
- Each entry says what led to it, the evidence, and what goes against it.
- This log starts on 2026-12-22. E1 was written after the fact.

## Checkpoints

### E1 (2026-09-29): A daily quiz and a Mac notification will make you revisit pages

| Line | |
|---|---|
| Came from | start. Date from the build notes in `docs/daily-revision/architecture.md`. |
| Evidence | 73 approvals against 18 page reads in 30 days, from the same doc. The remedy was a guess. |
| Against | No `revision-log.jsonl` exists in the vault on 2026-12-22, so no rating was stored. |
| Limit | Not known if the notification was delivered each day. |
| Status | replaced by E2 |
| ADR | `docs/daily-revision/adr.md` ADR 1 and ADR 2 |

### E2 (2026-12-22): The wiki must bring in new information before reminders are useful

| Line | |
|---|---|
| Came from | E1, and the owner's statement that the wiki gives nothing new unless they put data in it |
| Evidence | Owner's report. The last logged page read is 2026-10-27. The review queue is empty. |
| Against | none found. The vault has no period with automatic input to compare with. |
| Limit | One user. Not tested until the pipeline runs. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 1, ADR 2, ADR 3, ADR 5 |

### E3 (2026-12-22): Clips can save without review, if conflicts wait and each save has an undo

| Line | |
|---|---|
| Came from | E2, and ADR 3 of `docs/capture-conflict-review/`, which asked for calibration data first |
| Evidence | Measured: `calibrate_compare.py`, 40 of 45 pairs agree, 10 of 11 conflicts found |
| Against | 1 of 11 conflicts passed as overlap. 2 of 15 distinct clips were matched to a wrong page. The owner rejected 304 of 593 past clips. |
| Limit | Most conflict pairs are constructed. No pair comes from X bookmarks or LinkedIn. |
| Status | narrowed by E5 |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 4 |

### E4 (2026-12-22): The night work runs on GitHub, and topics adapt with a simple score

| Line | |
|---|---|
| Came from | E2. The owner wants the job to run with the Mac off, in this public repo, and wants it to learn from reads, clicks and searches. |
| Evidence | Measured: 40 page reads since April and 47 chat questions are logged. The choice of a simple score is a judgment from this small count. |
| Against | none found for GitHub Actions: `ai-digest` already uses scheduled workflows. Public logs and files are a risk, so ADR 1 encrypts the data. |
| Limit | Point values are guesses. Nothing is tested yet. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 1, ADR 6, ADR 7 |

### E5 (2026-12-22): Auto-save is not safe until page matching improves

| Line | |
|---|---|
| Came from | E3, and the first stage 1 trial |
| Evidence | Measured: 5 X posts already in the wiki, repeat check off. 3 of 5 were proposed as new pages, although a page holds each post. |
| Against | The labeled set gave 10 of 10 overlaps correct, but those clips had a closer wording to their page. |
| Limit | 5 posts only. The extractor can choose a different title on each run. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 4 |

### E6 (2026-12-22): X bookmarks work as input, but the job must also read images

| Line | |
|---|---|
| Came from | E5, and the first trial on real bookmarks |
| Evidence | Measured: 15 newest bookmarks. 4 "create", 11 "skip", 0 "append", 0 "hold". 8 skips were rejections, mostly jokes, politics and promotions. One skipped post about agent runtime design has 65 characters of text and 8 images, which the job did not read. |
| Against | The rules filtered most noise correctly. One rejected post, a self-hosting stack, may be useful. |
| Limit | 15 posts. The owner has not judged the decisions yet. No post tested the append or hold rules. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 2, ADR 4 |

### E7 (2026-12-22): A model finds the right page more often than word overlap, but it also picks neighbors

| Line | |
|---|---|
| Came from | E5 and E6 |
| Evidence | Measured: 41 cases in `calibrate_match.py`. "No page found" fell from 7 of 26 to 1 of 26. The exact page rose from 9 to 13 of 26. The 8-image post now gives 5 claims for the correct page. 9 X posts already in the wiki, repeat check off: 0 new pages, 5 exact pages, 4 related pages. |
| Against | False picks rose from 1 to 4 of 15, and the compare step stopped none of them. Haiku 4.5 did worse: 9 of 15 false picks. |
| Limit | The prompt was changed twice on the same cases. One of the 4 false picks is an error in the test labels. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 8 |

### E8 (2026-12-22): The save or skip answer is not stable for short posts

| Line | |
|---|---|
| Came from | E7. Two posts changed from "create" to "skip" in the second trial. |
| Evidence | Measured: 4 posts, 4 runs each. The cloud outage post gave 2 `ingest` and 2 `source_only`. The Krishna post gave 2 `ingest`, 1 `source_only` and 1 `reject`. |
| Against | The other 2 posts gave `ingest` in all 4 runs. |
| Limit | 4 posts. The two unstable posts are 464 and 349 characters long. |
| Status | replaced by E9 |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 4 |

### E9 (2026-12-22): Repeat reads and a source check make unattended saving usable, but page choice stays weak

| Line | |
|---|---|
| Came from | E8, and the owner's decision: judge the bookmarks and add the useful ones, with no list |
| Evidence | Measured: 2 runs on 15 bookmarks agree on useful or not for all 13 posts that loaded. The first 3 posts are in the wiki as new pages. |
| Against | A test on a copy found a page of invented advice from a post that only asked a question. It also found an image post judged without its images. Both are fixed. In the same 2 runs, 2 posts got a new page once and a neighboring page once. |
| Limit | 13 posts. Asking the matcher twice changed little: 11 of 26 wrong pages, before 12. No append has run on the real wiki. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 8, ADR 9 |

### E10 (2026-12-22): The night job works end to end in a rehearsal

| Line | |
|---|---|
| Came from | E4 and E9 |
| Evidence | Measured: 5 steps on copies, with real X and model calls. Exit code 0 each time, only counts in the log, no readable text in the files, and no post judged twice. |
| Against | none found in the rehearsal. The 2 image posts failed again, because the home network does not find the X image server. |
| Limit | A folder stood in for the GitHub release. The 3 judged posts were skips, so no new page passed through the full loop. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 10 |

## Open

1. Does a brief built from recent saves get opened more than the old topic of the day?
2. How often does Undo get used in the first month?
3. Is a saved post a better signal of value than a general clip?
