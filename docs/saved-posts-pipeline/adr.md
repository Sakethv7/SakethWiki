# Saved Posts Pipeline: Decisions

Status on 2026-12-22: the owner chose GitHub Actions, this public repo, X first, and LinkedIn later. The other choices are proposed.
Each ADR lists what is given up.

Level 3 for ADR 1 to ADR 7: [explainer flowchart](../visuals/saved-posts-pipeline-flow.html).

## ADR 1: Collect on GitHub Actions, and edit pages only on the Mac

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[GitHub starts the job at night] --> B[Unlock the encrypted wiki copy]
    B --> C[Read X, blogs and news]
    C --> D[Compare and write the brief]
    D --> E[Encrypt and store the results]
    E --> F{Is the Mac awake?}
    F -- no --> G[Results wait on GitHub]
    G --> F
    F -- yes --> H[Mac downloads and applies them]
    H --> I[Mac sends a new encrypted copy]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,F,G,H,I new;
```

All steps are new. GitHub does the night work, and the Mac makes every change to your pages.

**Context.** You want the job to run while the Mac is off. You also want one repo. That repo is public.

**Options.** (a) launchd on the Mac. (b) Actions in this repo, with readable data. (c) Actions in this repo, with encrypted data. (d) A second, private repo.

**Choice.** (c). Two encrypted files live as assets of one GitHub Release: `to-cloud.enc` and `from-cloud.enc`. A **release asset** is a file attached to a release. It can be replaced, so old copies do not stay in the git history. Only the Mac writes the first file and only the job writes the second, so they cannot conflict.

The key is in GitHub Secrets and in `.env`. Anyone can download the files, but nobody can read them without the key.

**Consequences.** Logs in a public repo are public too. The job may print only counts and error types, never titles, links or text. Pull requests from forks do not receive the secrets, and the workflow runs only on a schedule or by hand.

**Given up.** If the key leaks, your notes and bookmarks become readable. A private repo has a second barrier. Wiki pages change only after the Mac wakes. GitHub can also start a scheduled job late.

## ADR 2: Read X bookmarks through the official API with the existing key type

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[Sign the request with the X keys] --> B{Does X accept it?}
    B -- no --> C[Report: sign in with a PIN, or add credit]
    B -- yes --> D[Read the newest bookmarks]
    D --> E{Is this bookmark in the ledger?}
    E -- yes --> F[Stop reading]
    E -- no --> G[Add it to the ledger]
    G --> D
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,D,E,F,G new;
    class C bad;
```

Blue steps are new and the red step needs you. The job reads only until it finds a bookmark that it knows.

**Context.** "List your own bookmarks" is an X service that returns the posts you bookmarked. X offers two sign-in types for it: OAuth 1.0a (four fixed keys) and OAuth 2.0 (a token that lasts 2 hours and must be renewed).

**Options.** (a) OAuth 1.0a. (b) OAuth 2.0. (c) Browser automation. (d) Share each post by hand.

**Choice.** (a). The four keys are already in `.env`, and the job does not have to renew or store anything. With OAuth 2.0, the job would have to save a new token after each run, which is hard to do safely in a public repo.

X lists this read as an "owned read" at $0.001 per item.

**Evidence.** On 2026-12-22 the app key was valid, but X refused the access token with status 401. The signing code gives the same result as X's published example. The owner then replaced the token in the console, and X refused it again. X accepts signed requests that use only the app key, so the fault is in the token pair. X also reported that the API credit is used up (status 402).

**Consequences.** `--x-login` creates the token: you click Authorize on X and type a PIN. It writes the token to `.env`, so nobody copies it by hand. The API gives the list. The existing fxtwitter call gets the full text. If a short post only points to an article, the job also reads that article.

**Given up.** Fixed keys stay valid until you revoke them, so a leak is worse than with a 2-hour token. The PIN sign-in therefore asks for read-only access. The X bookmarks guide shows only OAuth 2.0, and only the reference page lists both types. Update, 2026-12-22: the token from the PIN sign-in read 15 bookmarks, so (b) is not needed.

## ADR 3: LinkedIn gives the list, you send the text

Status: deferred by the owner on 2026-12-22. X comes first. No export is needed now.

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[Request your LinkedIn export] --> B[Put the file in the wiki inbox]
    B --> C[Read links and save dates]
    C --> D[Show links as waiting, newest first]
    D --> E{Is the post worth keeping?}
    E -- no --> F[Dismiss it]
    E -- yes --> G[Send copied text or a screenshot]
    G --> H[Process it like an X post]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    class B,C,D,F,G,H new;
```

Blue steps are new. You handle each LinkedIn post once, and the rest is automatic.

**Context.** I found no official LinkedIn API for saved posts outside the EU, EEA and Switzerland program. The export includes your saved links, but no post text. Section 8.2 of the LinkedIn User Agreement bans software, including browser add-ons, that scrapes or copies the service. It also bans bots.

**Options.**

| Option | Automatic | Account risk |
|---|---|---|
| (a) Export for links, you send the text | Partly | Low |
| (b) Script in your signed-in browser | Yes | High. This is what the terms ban, on your real account. |
| (c) Script opens each link without sign-in | Mostly | Lower for the account, but still automated access. Many posts may not load. Not tested. |
| (d) Third-party exporter add-on | Mostly | High, and a third party can read your LinkedIn session. |

**Choice.** (a). For new posts, use one iPhone Shortcut in place of Save. It sends copied text or a screenshot to `/ingest`. The wiki already reads screenshots. For old posts, work through the waiting list when you want.

**Consequences.** `/ingest` must not fetch a LinkedIn link when the request already has text. Today it always fetches the link.

**Given up.** Full automation for LinkedIn. Old posts will not enter the wiki unless you send them. If you use X more after this change, that is a sign that the extra step costs too much. Then we look at (c) again.

## ADR 4: Save safe clips alone, and hold only conflicts

This changes ADR 3 of `docs/capture-conflict-review/`, which said "no automatic merge". That ADR asked for calibration data first. The data is in `architecture.md`.

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[Clip is extracted and compared] --> B{Is it useful for the wiki?}
    B -- no --> C[Skip it and record why]
    B -- yes --> D{What did the check find?}
    D -- nothing new --> C
    D -- new topic --> E[Create a page]
    D -- new facts for a page --> F[Copy the old page, then add]
    D -- conflict or unknown --> G[Hold it for you]
    E --> H[List it with Undo]
    F --> H
    G --> I[Notify: needs review]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,C,D,E,F,H,I new;
    class G bad;
```

Blue steps are new and the red step waits for you. You hear about a clip only when the wiki cannot decide.

**Context.** You do not want to review each clip. But the check missed 1 of 11 conflicts in the test.

**Options.** (a) Save everything. (b) Save by rule, hold conflicts, keep an undo copy. (c) Keep the review for all clips.

**Choice.** (b), with these rules:

| Extractor verdict | Band | Action |
|---|---|---|
| `reject` or `source_only` | any | Skip and record |
| `ingest` | `duplicate` | Skip and record |
| `ingest` | `distinct` | Create a page |
| `ingest` | `overlap` | Archive the page, then append |
| `ingest` | `conflict` or `unknown` | Hold for review |

Before auto-save starts, the page matcher must pass a new test, because it missed an existing page for 3 of 5 known X posts on 2026-12-22.

The first run is a dry run. It processes 15 bookmarks, writes nothing to the vault, and shows what it would do. Auto-save starts only after you approve that list.

**Consequences.** A bad append is visible in the run report, and Undo restores the old page. Undo refuses if the page changed again after the save.

**Given up.** Some wrong claims will enter the wiki before you see them. Some good `source_only` posts will be skipped. They stay in the ledger, so you can add them later.

## ADR 5: Write one topic brief each night

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[List pages changed this week] --> B{Are there any?}
    B -- no --> C[Pick a weak or unread page]
    B -- yes --> D[Pick the page with most new facts]
    C --> E[Choose the format]
    D --> E
    E --> F[Search the web for recent news]
    F --> G[Write the brief from your pages]
    G --> H{Is the brief valid?}
    H -- yes --> I[Show it in the morning]
    H -- no --> J[Show the page title only]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,D,E,F,G,H,I new;
    class J bad;
```

Uncolored and red steps are today's behavior, blue steps are new, and red is the fallback. What you saved this week decides the topic.

**Context.** Today's topic of the day is a title and a reason. You said that it gives you nothing new. You also said that you would skip a daily LeetCode problem.

**Options.** (a) Quiz questions. (b) One fixed summary. (c) One short brief with a format that fits the topic.

**Choice.** (c). The default format is a **design review**: what problem it solves, the parts, the flow with a diagram, the main trade-off, and what breaks first. Other formats are "what changed", "compare two ideas" and "read this". A coding problem appears at most once a week, and only for an algorithm topic.
The topic score of ADR 7 picks the topic.

Each brief also has the theme, 3 to 5 important points, what your new saves added, and one link to read. Web results have their own section with links. They do not enter the wiki unless you save them.

**Consequences.** A topic does not repeat for 14 days, unless new facts arrive. The brief replaces the topic in `/revision/today`, so the current Mac notification shows it with no change.

**Given up.** No format is truly unskippable. The brief competes on being short and new, and I have no evidence yet that this works. Proposed test: if you open fewer than 4 of the first 14 briefs, change the content before we build a phone app. Until the phone change, you see the brief only on the Mac.

## ADR 6: Read blogs and news, but keep them out of the wiki until you save them

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[Read company blogs and tech news] --> B{Is it about a topic you follow?}
    B -- no --> C[Drop it]
    B -- yes --> D{Does your wiki already say it?}
    D -- yes --> C
    D -- no --> E[Show it in the brief]
    E --> F{Do you tap Save?}
    F -- yes --> G[Process it like a bookmark]
    F -- no --> H[It stays out of the wiki]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,F,G,H new;
```

All steps are new. The news can suggest things, but only you decide what enters the wiki.

**Context.** You want tech news, articles and company engineering blogs, not only your own saves.

**Options.** (a) Save all relevant items. (b) Show items in the brief and save on a tap. (c) No outside sources.

**Choice.** (b). Blogs come from a short list of RSS feeds. An **RSS feed** is a file that a site publishes with its newest articles. News comes from Tavily, a search service. At most 5 outside items appear in one brief.

**Consequences.** A bookmark means "I chose this". A news item does not, so it gets no automatic save.

**Given up.** You can miss a good article if you do not tap Save. The feed list needs care when a site changes its address.

## ADR 7: Adapt topics with a simple score, not a trained model

### Visual Level

Explainer: [saved-posts-pipeline-flow.html](../visuals/saved-posts-pipeline-flow.html)

```mermaid
flowchart TD
    A[Record saves, questions and taps] --> B[Reduce the weight of old signals]
    B --> C[Give each topic a score]
    C --> D{Is this the one pick in five?}
    D -- no --> E[Pick a topic by score]
    D -- yes --> F[Pick a topic at random]
    E --> G[Record if you opened it]
    F --> G
    G --> A
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,F,G new;
```

All steps are new. What you do changes the score, and random picks show if the score helps.

**Context.** You want the system to improve from what you read, click, search and add. The vault has 40 logged page reads since April and 47 logged chat questions. This is too little data to train a model.

**Options.** (a) A fixed score with decay. (b) A trained recommender. (c) An LLM that guesses your interests from the logs.

**Choice.** (a).

| Signal | Points |
|---|---|
| Bookmark on the topic | 5 |
| Chat question on the topic | 4 |
| Tap "More" or "Less" | +5 or -5 |
| Open a link in the brief | 2 |
| Brief not opened | -1 |

Points halve every 21 days. The point values and the 21 days are guesses. The brief always shows why it picked the topic.

**Consequences.** Compare the open rate of scored picks and random picks. If they are equal after 40 briefs, the score does not help. Forty briefs is still a small sample.

**Given up.** The score cannot find subtle patterns. One brief in five may be less relevant. General browsing is not tracked, because it adds noise and privacy risk.

## ADR 8: Read the images of short posts, and let a model pick the page

### Visual Level

```mermaid
flowchart TD
    A[Get the post text] --> B{Is the text under 1,500 characters?}
    B -- no --> D[Extract the useful claims]
    B -- yes --> C[Download up to 8 images, skip any that fail]
    C --> D
    D --> E{Is it useful for the wiki?}
    E -- no --> F[Skip it and record why]
    E -- yes --> G[Ask a model to pick from 8 close pages]
    G --> H{Did the model answer?}
    H -- no --> I[Hold it for you]
    H -- yes --> J{Does one page fit?}
    J -- no --> K[Create a page]
    J -- yes --> L[Compare the claims with that page]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,C,G,H,J new;
    class I bad;
```

Uncolored steps exist today, blue steps are new, and the red step waits for you. The model sees the images, and it picks the page by meaning and not by shared words.

Level 3 is skipped. This chart already shows the steps of today around the change and each failure path.

**Context.** The first trial skipped a post that had 65 characters of text and 8 diagrams. The page matcher compared words, so it proposed new pages for posts that the wiki already held.

**Options for images.** (a) Text only. (b) Images of every post. (c) Images only when the post has little text.

**Options for matching.** (a) Word overlap, as today. (b) Search gives 8 pages and one Haiku 5.5 call says "same", "part", "neighbor" or "none". (c) Merge duplicates by hand later.

**Choice.** (c) for images and (b) for matching. Only "same" and "part" count as a match. The normal capture path still uses word overlap. Only the saved posts use the new matcher.

**Evidence.** `backend/calibrate_match.py`, 41 cases, on a temporary copy of the vault:

| | Word overlap | Model |
|---|---|---|
| Clip has a page (26): exact page found | 9 | 13 |
| Clip has a page: another page picked | 10 | 12 |
| Clip has a page: no page found | 7 | 1 |
| Clip has no page (15): correct "none" | 14 | 11 |
| Clip has no page: page picked | 1 | 4 |

A second check used 9 X posts that the wiki already holds, with the repeat check off. None became a new page. 5 went to the page that holds them, and 4 went to a related page.

Some errors are near misses, for example `rag-evaluation-quality-scores` for `rag`. One of the 4 false picks is an error in the test: `geo-interceptor-2` holds that same source.
The prompt was changed twice on these same cases, so the result is probably a little optimistic.

**Update, same day.** The matcher now asks twice and needs the same page both times. Wrong pages fell only from 12 to 11 of 26, and "no page found" rose from 1 to 2. False picks stayed at 4 of 15. The page choice is still the weak point.

**Consequences.** Two more calls per useful post, $0.0039 each on average. Extraction with images costs about $0.014, and without images $0.007.

**Given up.** Fewer duplicate pages, but more clips on a neighboring page. The compare step did not catch the false picks. Images of long posts and all videos stay unread.

## ADR 9: Judge each bookmark alone, and save only what the post says

### Visual Level

```mermaid
flowchart TD
    A[Get the post and its images] --> B{Did the images load?}
    B -- no --> C[Record nothing, try again next run]
    I -- conflict or unknown --> L[Put it in the review queue]
    B -- yes --> D[Read the post up to 3 times]
    D --> E{Did one read find it useful?}
    E -- no --> F[Skip it and record why]
    E -- yes --> G[Drop claims that the post does not make]
    G --> H{Are any claims left?}
    H -- no --> F
    H -- yes --> I{What did the page check find?}
    I -- nothing new --> F
    I -- new topic or new facts --> J[Copy the old page, then save]
    J --> K[Record it, ready for undo]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,D,E,G,H,J,K new;
    class C,L bad;
```

Uncolored steps existed before and blue steps are new. Red steps leave the post for the next run or for you. You bookmark a post, and the wiki decides alone if it teaches something.

Level 3 is skipped. This chart already shows the steps around the change and each failure path.

**Context.** You do not want a list to review. But the extractor gave short posts a different verdict on each run. It also wrote advice for a post that only asked a question.

**Options.** (a) One read decides. (b) A keep-or-drop list. (c) Up to 3 reads, where one useful read keeps the post and 2 rejections drop it, then a check of each claim against the post.

**Choice.** (c). You rejected (b) on 2026-12-22.

**Evidence.** Two full runs on 15 bookmarks gave the same useful-or-not answer for all 13 posts that could load. The invented outage page is gone.

**Consequences.** A skipped post is recorded and not judged again. An append adds only the new claims. If the summary update fails, the page keeps its old summary. A conflict goes to the review queue.

**Given up.** More model calls for short posts, up to 3 reads and one check. A true and useful inference is dropped if the post does not state it.

## ADR 10: Exchange two encrypted files through a draft release

### Visual Level

```mermaid
flowchart TD
    A[Mac sends an encrypted wiki copy] --> B[GitHub starts the job at night]
    B --> C{Did X give the bookmarks?}
    C -- no --> D[Store the error and mark the run failed]
    C -- yes --> E[Judge the new posts]
    E --> F[Store encrypted results]
    F --> G[Mac looks for results each hour]
    D --> G
    G --> H{Is there an error, or no run for 3 days?}
    H -- yes --> I[Show one Mac notification a day]
    H -- no --> J[Add the results to the wiki]
    I --> J
    J --> A
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,E,F,G,H,J new;
    class D,I bad;
```

All steps are new, and red steps tell you about a problem. The two computers never talk directly. They leave encrypted files for each other.

Level 3 is skipped. All steps are new, and this chart shows each failure path. The [pipeline explainer](../visuals/saved-posts-pipeline-flow.html) shows the parts around it.

**Context.** ADR 1 chose encrypted release assets. This ADR records how they work.

**Options for the release.** (a) A public release. (b) A **draft release**, which only people with write access to the repo can see.

**Choice.** (b). So a reader needs access to the repo and the key. **Fernet** does the encryption. It also refuses a file that someone changed.

**Rules.**

1. The job keeps each result in `from-cloud.enc` until the Mac's ledger holds it. So nights with the Mac off lose nothing.
2. The job prints only counts and error types.
3. Python packages and GitHub actions have fixed versions, because the job holds secrets.
4. The Mac sends page text, source records and the extraction rules. It does not send images, chats or logs.
5. A conflict goes to your review queue, and the Mac shows a notification.

**Evidence.** One full rehearsal on copies, with real X and model calls and a folder in place of the release. The job took 11 seconds for 5 posts. The wiki copy is 511 KB.

**Consequences.** `gh` must stay signed in on the Mac. The first real run must still prove that `gh` can read a draft release from inside a workflow.

**Given up.** Results arrive up to 1 hour after the Mac wakes. GitHub stops scheduled workflows in a public repo after 60 days without repo activity. The 3-day notification tells you if this happens.
