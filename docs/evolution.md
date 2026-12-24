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
    L --> M[E11: check the post and the wiki against sources]
    M --> N[E12: false claims are caught, wrong pages still hide errors]
    N --> O[E13: a rejection needs the larger model too]
    O --> P[E14: read the whole post, and say how sure a summary is]
    P --> Q[E15: whole posts are read, and summaries name what is unproven]
    Q --> R[E16: speech and frames recover the content of a clip]
    R --> S[E19: clips are read on GitHub too, and fast]
    F -- first scheduled night --> T[E18: the GitHub timer is hours late, so start it in the evening]
    classDef old fill:#e5e7eb,stroke:#6b7280,color:#000;
    classDef now fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    class A,J old;
    class C,F,G,H,I,K,L,M,N,O,P,Q,R,S,T now;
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

### E11 (2026-12-22): The night job is live, and saved claims still need a truth check on both sides

| Line | |
|---|---|
| Came from | E10, and the owner's question: how do we know that a post, or the wiki itself, is true? |
| Evidence | Measured: the first GitHub run passed and found no new posts. Of 250 wiki sections, 24 have a web link and 169 have no link. Four searches limited to official sites each gave a usable primary source. |
| Against | Three open web searches gave mostly blogs and vendor pages, so "search the web" alone is not a source of truth. |
| Limit | 7 searches. No fact check is built. The pages saved today are not checked. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 10, ADR 11 |

### E12 (2026-12-22): The fact check catches false claims, but it finds a wiki error only on the page that the picker chooses

| Line | |
|---|---|
| Came from | E11 |
| Evidence | Measured on 50 cases. Sonnet 5.6: 4 runs, 10 of 10 false claims caught each time, 7 to 9 of 10 wrong wiki facts corrected, 0 wrong corrections. Haiku for plain claims with Sonnet for disagreements: 2 partial runs, 10 of 10 caught, 8 and 9 corrected, 0 wrong. A planted error on a copy was corrected everywhere on its page, and Undo restored it. |
| Against | In 2 rehearsals the planted error stayed. First, a filter in `capture_compare.py` removed the conflict. That is fixed. Then the page picker chose a new page. That is open. |
| Limit | Claude wrote the cases about well-known facts, and the owner has not reviewed them. New topics have fewer official sources: 4 real posts gave 15 claims in one rehearsal and 14 in the next, and all got "author's view" or "unverified". No GitHub run yet. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 9, ADR 11 |

### E13 (2026-12-22): Short test claims hid that Haiku rejects long true claims

| Line | |
|---|---|
| Came from | E12, and the first GitHub run with the fact check |
| Evidence | Measured: the run judged 3 new posts. It rejected 2 of 5 claims of one post, and neither quote disproved its claim. In a repeat on fetched pages with the same prompt, Haiku rejected one of them 2 of 2 times. Sonnet rejected neither in 4 tries. Of 7 false claims, both models caught 6. A rejection now needs Sonnet too. |
| Against | Both models missed one false claim that was long and mostly true. It would get the label "unverified". |
| Limit | 9 claims: 2 long true, 3 long false and 4 short false. The other lost claim was not rejected again in the repeat, because the page text was different. Claude wrote the false ones. `cases.json` still holds only short claims. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 11 |

### E14 (2026-12-22): The job misses parts of a post, and its summaries sound too sure

| Line | |
|---|---|
| Came from | E13, and the owner's note that many bookmarks are threads or hold images and clips |
| Evidence | Measured on the 18 handled bookmarks: 5 have a follow-up post by the author, and 4 have a clip. The prompt asks for exactly 5 points, and a post about 7 designs lost 2. The summary prompt asks for "a confident statement", and one summary states 5 unverified points as facts. |
| Against | Only 1 of the 5 follow-ups adds knowledge. So threads matter less in these bookmarks than expected. |
| Limit | 18 bookmarks, and no thread longer than 2 posts. The service gives no captions for the 4 clips. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 12, ADR 13, ADR 14, ADR 15 |

### E15 (2026-12-22): The job now reads the whole post, and a summary names what is not proven

| Line | |
|---|---|
| Came from | E14 |
| Evidence | Measured on 7 real posts, with 9 searches: the RAG post gave all 7 designs, a follow-up added 2 points, and an advertisement in a follow-up was ignored. Haiku 5.5 with the strict prompt named unproven claims in 8 of 8 summaries. The first version did so in 5 of 8. |
| Against | A second reading of an older post rejected it, so a full redo would have removed its page. I added labels to 3 older pages and did not read them again. The sub-agents post was matched to another page the second time. |
| Limit | The longest thread has 2 posts. The 4 posts with clips are jokes and gossip, so a useful post with a clip is not tested. The summary test has 4 pages, and it looked for words such as "one author argues". |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 12, ADR 13, ADR 14, ADR 15 |

### E16 (2026-12-22): A clip can hold the content of a post, and speech plus frames recover it

| Line | |
|---|---|
| Came from | E15, and the owner's question about clips up to 5 minutes |
| Evidence | Measured with the extractor of the app on 7 clips. An explainer with speech went from a skip to 5 or 6 points in 7 of 7 tries. Silent demos gave 3 to 6 points in 9 of 9 tries when the post said almost nothing. All 4 numbers read from one demo were correct. A rally and a meme stayed rejected. |
| Against | If the post already explains the demo, the clip adds nothing: 6 points on average with it, 7 without. After one try I believed that silent clips are useless. The repeats showed that this was wrong. |
| Limit | One explainer with speech. Claude chose the technical clips, and replaced the text of 3 posts for the silent test. Only the Mac was timed. I did not fact check the points. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 16, ADR 17 |

### E17 (2026-12-22): The clip reader works in the real pipeline, and the trial found an older bug

| Line | |
|---|---|
| Came from | E16, and the owner's approval of ADR 16 and ADR 17 |
| Evidence | Measured: 4 real posts through the full code on a copy of the wiki, with the fact check replaced by a stub. The explainer (217 s) and a silent demo (35 s) gave 6 and 8 points. The rally (45 s) and the meme (261 s) were rejected. The helper took 2 to 25 s for each clip on the Mac. |
| Against | In the first trial the explainer went to review, not to the wiki. The cause was an older bug: if two posts of one night go to the same page, the second comparison read a field that does not exist. It is fixed, with a test. A second run gave a new page. |
| Limit | The fact check of clip points and the speed on GitHub are not measured. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 16, ADR 17 |

### E18 (2026-12-23): The timer of GitHub is too late to give results by the morning

| Line | |
|---|---|
| Came from | E4, and the first scheduled night. No run existed 4 hours 20 minutes after the planned time. |
| Evidence | Measured on the weekly job of another repo of the owner: 37 runs in 37 weeks, none skipped. The delay was 0.4 to 15 hours, with a median of 2.1 hours. In the last 8 weeks the median was 6.6 hours. The GitHub docs say that such jobs can be late or dropped. |
| Against | From April to August most delays were under 2 hours, so the delay can become short again. |
| Limit | That GitHub was only late on this night is inferred. The cause is not visible to us. The other job runs once a week at another hour. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 20. ADR 18 and ADR 19 are on hold |

### E19 (2026-12-23): Clips are read on GitHub, and speed is not a problem

| Line | |
|---|---|
| Came from | E17, which left the speed on GitHub and the fact check of clip points open |
| Evidence | Measured in one real run that I started by hand: 7 new posts in 73 seconds, with 5 clips of 655 seconds in total and no error. One clip gave a new page. Its 4 claims went through the fact check: 3 unverified and 1 opinion. |
| Against | A post with a clip of 530 seconds was skipped after only its text was read, because the limit is 5 minutes. The value of that clip is not known. |
| Limit | One run. No clip point has been confirmed by an official source yet. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 16, ADR 17 |

### E20 (2026-12-24): The job picks and copies well, but it rarely confirms a fact and it misses long content

| Line | |
|---|---|
| Came from | E15 and E19, and the owner's question about how good the results are |
| Evidence | Claude read all 29 decisions so far beside the posts. 11 were saved and 18 skipped. None of the 11 is noise, and 1 is weak (a to-do list). 3 skips lost useful content: 2 clips over 5 minutes, and 1 quoted X article that the service returns without its text. Of 58 saved points, 28 are views, 28 unverified and 2 confirmed. Measured test on 5 stored claims: as written, 1 of 5 was confirmed. Split into single facts, 6 of 9 were. None of 5 false facts was confirmed. |
| Against | All numbers in the points of one 7-image post match the images. So the reading of images is not the weak part. |
| Limit | One reader, Claude, and no labels from the owner. Claude wrote the single facts and the false ones. Useful is a guess about the owner's taste. |
| Status | current |
| ADR | none yet |

### E21 (2026-12-24): The first scheduled night ran, 7 hours late

| Line | |
|---|---|
| Came from | E18 |
| Evidence | Measured: planned for 03:37 UTC, started at 10:51 UTC, finished in 93 seconds. 4 new posts, no error. |
| Against | It started at 5:51 am in New York, so the results were still ready before the morning. |
| Limit | One night. |
| Status | current |
| ADR | `docs/saved-posts-pipeline/adr.md` ADR 20 |

### E22 (2026-12-24): Single facts get confirmed, and longer content reaches the wiki

| Line | |
|---|---|
| Came from | E20 |
| Evidence | Measured on a copy of the wiki with the real posts. On 5 posts that were saved before, 2 of 25 checkable points were confirmed. Now 8 of 31 are confirmed and 15 are partly confirmed. The 3 useful posts that were skipped are saved. In the final version, none of 16 false claims was confirmed: 14 were rejected and 2 got "unverified". The old checker did the same on the same pages. |
| Against | The first version called one false claim partly confirmed, because the model corrected the claim when it split it. The whole claim is now judged too. In 1 of 3 tries a post that only asks a question got a point. |
| Limit | One run for each post in the final version, and 8 of the 29 posts were run in it. Claude wrote the false claims. No GitHub run yet. |
| Status | current |
| ADR | none. The owner asked for the fixes without design docs |

## Open

1. Does a brief built from recent saves get opened more than the old topic of the day?
2. How often does Undo get used in the first month?
3. Is a saved post a better signal of value than a general clip?
4. Do results arrive by the morning with the start at 10:37 pm? Check after 2 weeks. If not, build ADR 18.

### E23 (2026-12-24): A Slack message with the day's questions may bring recall back

| Line | |
|---|---|
| Came from | E1, and the owner's request for a reminder on Slack or iMessage |
| Evidence | Measured: no SakethWiki app process on 2026-12-24, so the 8:30 timer could not run then. No `revision-log.jsonl` exists. That a phone message changes behavior is a guess. |
| Against | E2: the wiki must bring new information before reminders are useful. |
| Limit | Not built. One check of the app process, not a history. |
| Status | current |
| ADR | `docs/daily-revision/adr.md` ADR 7 to ADR 9 |

### E24 (2026-12-24): The reminder script works, but the default question model has no credit

| Line | |
|---|---|
| Came from | E23, and the first dry run of `backend/reminder.py` |
| Evidence | Measured: with `gemini-2.5-flash`, 5 of 5 question calls failed, and one checked call gave HTTP 402 "prepayment credits are depleted". With `claude-haiku-5-5`, 5 of 5 questions were made. |
| Against | none found |
| Limit | One day. No message was sent to Slack. Other tasks that use Gemini were not tested, so their failure is inferred. |
| Status | narrowed by E25 |
| ADR | `docs/daily-revision/adr.md` ADR 7 to ADR 9 |

### E25 (2026-12-24): Gemini makes questions again after a credit purchase

| Line | |
|---|---|
| Came from | E24. The owner added prepaid credit. |
| Evidence | Measured: one call with `gemini-2.5-flash` made 3 questions for one page. |
| Against | none found |
| Limit | One call. The 5 saved questions of 2026-12-24 came from `claude-haiku-5-5`. |
| Status | current |
| ADR | none |

### E26 (2026-12-24): The first Slack message was sent

| Line | |
|---|---|
| Came from | E23 and E25 |
| Evidence | Measured: the launchd timer ran `reminder.py --send`, and the log and state file record a send at 12:35. |
| Against | none found |
| Limit | One send. The phone push is not confirmed. Nothing shows yet that the message brings recall back. |
| Status | current |
| ADR | `docs/daily-revision/adr.md` ADR 7 and ADR 8 |
