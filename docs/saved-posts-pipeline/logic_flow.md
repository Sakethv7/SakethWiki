# Saved Posts Pipeline: Logic Flow

## Visual Level

```mermaid
flowchart TD
    A[Start the night job] --> B[Collect new saves]
    B --> C[Take the next post, newest first]
    C --> D{Did all its steps work?}
    D -- yes --> E[Save, hold or skip it]
    D -- no --> F{Has it failed 3 times?}
    F -- no --> G[Try again tomorrow]
    F -- yes --> H[Mark it failed and report it]
    E --> I{Any posts left, under 15 done?}
    G --> I
    H --> I
    I -- yes --> C
    I -- no --> J[Write the brief and the report]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,I,J new;
    class F,G,H bad;
```

All steps are new: blue is the normal path and red is the failure path. One bad post never stops the run.

## 1. States of a saved post

The ledger holds one state for each post. A **state** says what must happen next.

```mermaid
stateDiagram-v2
    [*] --> found: X bookmark
    [*] --> waiting_text: LinkedIn link
    waiting_text --> found: you send the text
    waiting_text --> dismissed: you dismiss it
    found --> saved: safe
    found --> held: conflict or unknown
    found --> skipped: not useful or nothing new
    found --> failed: 3 failed nights
    held --> saved: you approve
    held --> dismissed: you reject
    saved --> undone: you undo
```

*Caption: each post moves forward once. Only `found` posts enter the nightly work.*

## 2. The night run

On GitHub:

1. Download `to-cloud.enc` and decrypt it. It holds the page text, the ledger and the topic scores.
2. Read new X bookmarks. If X fails, record it and continue.
3. Take up to 15 `found` posts, newest first. Get the text, and the images if the text is short. Extract the claims, pick the page, compare them, and apply the rules of ADR 4.
4. Read blogs and news for the topics with the best scores.
5. Pick the topic and write the brief.
6. Encrypt the results and replace `from-cloud.enc`. Print only counts.

On the Mac, when it wakes and every hour:

1. Download `from-cloud.enc`. If its run id is already applied, stop.
2. Compare each clip again if its target page changed since the upload.
3. Apply each save as in section 3.
4. Encrypt the new pages, ledger and scores, and replace `to-cloud.enc`.

If the Mac is off for several nights, the job must not lose results. So `from-cloud.enc` keeps all results until `to-cloud.enc` shows that the Mac applied them.

## 3. One automatic save

The order matters here, because a stop in the middle must not cause a double save.

1. Put the extracted item in the queue with its ledger id.
2. If the action is `hold`, stop here. The item waits in the normal review queue.
3. For an append, set `resolution` to `append` and copy the old page to `meta/replaced/`. If the copy fails, hold the item.
4. Call the same decision function that the Approve button uses.
5. Store the page name, the archive path and the new page hash in the ledger.

If the Mac stops between steps 4 and 5, the ledger still says `found`. The next run calls `_find_duplicate`, finds the link in `sources/`, and marks the post `saved`. That post then has no Undo entry. The archive copy still exists on disk.

## 4. Undo

1. Read the ledger row. It must be `saved`.
2. Compare the current page hash with the stored hash. If they differ, refuse, because a newer edit would be lost.
3. For an append, restore the archive copy.
4. For a new page, move the page to `meta/replaced/`. Nothing is deleted.
5. Update the search index and set the state to `undone`. The job will not add that post again.

## 5. The topic brief

1. List the pages that the job changed in the last 7 days. Remove topics from the last 14 days, unless they have new facts.
2. Pick the page with the most new claims. If there is none, use the current weighted pick.
3. Choose the format from the page's shape. Architecture and mechanism pages get a design review.
4. Run one web search for recent news on the topic.
5. Ask the model for the brief. It may use only your page, its linked pages and the search results.
6. Check that all fields exist, and that each link is in the input. Remove a link that is not.
7. Store the brief under today's date.

## 6. The fact check

It runs in the night job, after the claims are checked against the post and compared with the page.

1. Sort each claim: fact or view. A view gets the label "(author's view)" and skips the next steps.
2. Name up to 4 official sites for the subject. Write a query from the post only.
3. Search those sites and fetch the best 3 pages.
4. If the wiki disagrees, give the model both claims as A and B in random order. If not, give it the one claim.
5. The model answers for each claim: supported, contradicted or not settled. It adds the exact quote, the version, and the reason for the disagreement.
6. Code looks for the quote in the fetched page. If it is not there, the answer becomes "not settled".
7. Before a claim is left out, Sonnet judges it again. If Sonnet does not agree, its answer counts. Before a correction, ask the judge again with A and B in the other order. A different answer becomes "ask".
8. Apply the table of ADR 11. The result travels to the Mac with the evidence.
9. The Mac compares the page hash again. If the page changed, it does not correct it, and it puts the case in the review queue.

## 7. The whole post

### Visual Level

```mermaid
flowchart TD
    A[Load the thread] --> B{Is one of its posts already handled?}
    B -- yes --> C[Skip it]
    B -- no --> D[Read the text and up to 8 photos]
    D --> E[Write 1 to 10 points and drop invented ones]
    E --> F{Do its facts fit in the search limit?}
    F -- no --> G[Leave it for the next night]
    F -- yes --> H[Check, label and save the points]
    H --> I[Write the summary, then count the labels]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,F,I new;
    class H old;
    class G bad;
```

Grey exists today, blue is new or changed, and red is the failure path. A post is saved whole or it waits.

1. Load `/2/thread/<id>` from fxtwitter. An error or an empty answer is a failure, and the post is tried again.
2. Keep the posts with the author id of the bookmark, in time order.
3. If the ledger or a source record holds one of their ids, skip the post.
4. Join the texts. Add the quoted post, a linked article and the text of an X article as today.
5. Load up to 8 photos of the joined posts. If none loads, the post fails.
6. If there is a clip, read it as section 8 says. Add the length that was not watched to the result.
7. Extract 1 to 10 points. Ignore promotion. Remove points that the posts do not make.
8. Sort the points. Reserve one search for each fact. If they do not fit, reserve nothing and leave the post with the action `waiting`.
9. Check the facts and save, as in section 6.
10. Give the labeled points to the summary step. Then count the labels in code and write the line.

The posts of a night run in parallel, so step 8 uses a lock. Newer bookmarks can take the searches first.

## 8. A video clip

### Visual Level

```mermaid
flowchart TD
    A[Take the next clip of the post] --> B{Does it fit in the 5 minutes of this post?}
    B -- no --> C[Note its length as not watched]
    B -- yes --> D{Did it download?}
    D -- no --> E[Fail the post and try the next night]
    D -- yes --> F{Did the helper read it?}
    F -- no --> C
    F -- yes --> G[Add its transcript and frames]
    G --> H{Any clips left?}
    C --> H
    H -- yes --> A
    H -- no --> I[Judge the post]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class I old;
    class A,B,D,F,G,H new;
    class C,E bad;
```

Grey exists today, blue is new or changed, and red is the failure path. A network error is tried again. A file that cannot be read gets a note, because it would fail each night.

1. List the clips of the thread and of the quoted posts, in order.
2. Take clips until their total length is 300 seconds. Note the rest.
3. Download the 720p MP4 file. Accept only `https://video.twimg.com/`, with no redirect, and 100 MB at most.
4. Start `clips.py` with an empty environment and a limit of 5 minutes.
5. The helper removes parts with no speech, and writes the transcript with a time for each line.
6. The helper looks at one frame for each second, and keeps up to 12 that differ most.
7. Add the transcript to the post text, with the warning that it is automatic. Add the frames after the photos.
8. Go on with step 7 of section 7. The claims must come from the text, the photos, the transcript or the frames.
9. Delete the video. Keep the transcript in the source record.

Clips are read one at a time, because the speech step uses all processor cores.

## 9. A late start

On hold since 2026-12-23. ADR 20 moves the timer to 10:37 pm first, so the times below are the old ones.

### Visual Level

```mermaid
flowchart TD
    A[Finish the hourly work] --> B[Find the last 08:17 UTC]
    B --> C{Does GitHub list a run since then?}
    C -- yes --> D[Stop]
    C -- no --> E[Start the job]
    E --> F{Did it start?}
    F -- yes --> D
    F -- no --> G[Log it and try again in 1 hour]
    C -- no answer --> G
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A old;
    class B,C,D,E,F new;
    class G bad;
```

Grey exists today, blue is new, and red is the failure path. The Mac keeps no record of its own, because the run list of GitHub is the record.

On the Mac, at the end of each hourly check:

1. Find the slot: today at 08:17 UTC, or yesterday if that time has not come yet.
2. Ask GitHub for one run of the workflow since the slot, in any state.
3. If there is one, stop. If there is none, send the start request.
4. If step 2 or 3 fails, print the error type to the log. The next hour tries again.

On GitHub, before any call to X or a model:

1. If the timer did not start this run, go on.
2. Read the time in `from-cloud.enc`. If it is after the slot, print `{"already_ran": true}` and stop without an error.

**Example.** At 3:16 am the slot is still 3:17 am of yesterday, and a run exists, so nothing happens. At 4:16 am no run exists since 3:17 am, so the Mac starts one. It takes about 2 minutes. At 5:16 am the Mac adds the results. At 10 am the timer of GitHub fires, finds the results and stops.

**Two starts at the same moment.** The workflow runs one job at a time. If the start of the Mac is first, the timer finds its results and stops. If the timer is first, the Mac normally finds that run. A gap of a few seconds stays, and then the job runs twice. That is safe, because the second run skips the posts of the first one.

## 10. Failures

| Failure | What happens | What you see |
|---|---|---|
| X refuses the token | X is skipped. Other steps run. | "Sign in to X again" (`--x-login`) |
| X credit is used up (402) | X is skipped. Other steps run. | "Add X credit" |
| Decryption fails | The run stops and changes nothing | "Last run: 2 days ago" |
| GitHub is late, or skips a scheduled run | The next run reads both days | Nothing. A notification after 3 days without results |
| Post was deleted or is private | Marked `failed` after 3 nights | Listed in the report |
| Model call fails | The client retries, then the post waits for tomorrow | Nothing, unless it fails 3 times |
| An image does not load | The other images and the text are used. If none loads, the post waits for the next run | `failed` in the run output |
| Page matcher gives no answer | Band is `unknown`, so the post is held | "Needs review" |
| The thread does not load | Post failed | Nothing. The post is tried again the next night |
| The night has no searches left | Post waits | A count of waiting posts in the log |
| A clip does not download, or the clip packages or speech model are missing | Post failed | Nothing. The post is tried again the next night |
| A clip is too long, or cannot be read | The text and photos are used | "Clip not watched" in the source record and the ledger |
| The search service fails | The post is not judged, and the job fails | A notification. The post is tried again the next night |
| Search finds no official page | The claim is "not settled" | The label "unverified", or a review if the wiki disagrees |
| The quote is not in the page | The claim is "not settled" | Same as above |
| Fact check stops with an error | The post waits for the next night | Nothing |
| Compare fails | Band is `unknown`, so the post is held | "Needs review" |
| Understanding update fails | Post is held and the page does not change | "Needs review" |
| Archive copy fails | Post is held and the page does not change | "Needs review" |
| Export has unknown columns | File stays in the inbox | "LinkedIn file not understood" |
| Web search fails or has no key | Brief has no news section | A shorter brief |
| Brief fails | The page title is shown, as today | A title only |
| Whole job fails | The last report keeps its old date | Dashboard shows "last run: 2 days ago" |

## Open questions

1. A held post needs a notification. Until the phone change, it appears only in the Dashboard and the Mac notification text. Is that enough for the first weeks?
2. Text from a web page is cut at 5,000 characters today. Long articles lose their end. Should this change raise the limit?
