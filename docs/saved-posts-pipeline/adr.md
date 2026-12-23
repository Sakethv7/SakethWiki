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

## ADR 11: Check facts against primary sources, and test the post and the wiki equally

Status: accepted, built and live on 2026-12-22.

### Visual Level

Explainer: [adr-11-fact-check.html](../visuals/adr-11-fact-check.html)

```mermaid
flowchart TD
    A[Take one claim from the post] --> B{Can a source prove it true or false?}
    B -- no, it is a view --> C[Save it as the view of the author]
    B -- yes --> D[Search official docs and papers]
    D --> E{Does a source settle it?}
    E -- no, and the wiki disagrees --> F[Keep the wiki text and ask you]
    E -- no, and the wiki is silent --> G[Save it with the label unverified]
    E -- yes --> H{Who does the source support?}
    H -- the post --> I[Save the claim, and correct the wiki if it disagrees]
    H -- the wiki, or neither --> J[Leave the claim out and record why]
    H -- both, in different cases --> K[Save both, each with its condition]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,G,H,I,K new;
    class F,J bad;
```

All steps are new. Red steps are where a claim does not enter the wiki. A disagreement starts a check of both sides, and the wiki does not win because it was there first.

**Context.** Today a claim passes if the post says it. Nothing checks if it is true. If a claim conflicts with a page, the wiki treats its own text as correct. But the wiki is not better sourced than a post: of 250 sections, 24 have a web link, 57 come from private notes, and 169 have no link.

A **primary source** is the origin of a fact: official docs, a paper, a standard or source code.

**Options for the truth.** (a) The knowledge of the model. (b) An open web search. (c) A search limited to official sites that the model names for the subject.

**Choice for the truth.** (c). The model only names where to look. It never decides from memory.

**Evidence.** Three open searches gave mostly blogs, and some came from companies that sell the product in question. Four limited searches each gave a usable official page or paper. One also gave docs for PostgreSQL 7.1, so the check must compare versions.

**Options for the judgment.** (a) Ask "is the post right?". (b) Show both claims as A and B, without saying which one is the wiki.

**Choice for the judgment.** (b), so the model cannot prefer a side. It must return an exact quote for its answer. Code then looks for that quote in the fetched page. No quote means "not settled".

**Why two claims can disagree.**

| Reason | Example | Result |
|---|---|---|
| One is wrong | The page has a wrong default value | Correct or leave out the wrong one |
| Different version or date | True in version 7, changed in version 17 | Save both with the version |
| Different condition | Fast for reads, slow for writes | Save both with the condition |
| Different meaning of a word | "Agent" as a process or as a model loop | Save both with the definition |
| It is a view | "Specs come first" | Save it as a view |
| Both are wrong | | Correct the wiki and leave out the claim |

**When the wiki corrects itself.** All of these must be true. If one is not, the case goes to the review queue with the evidence.

1. The source is on a fixed list of official sites in `fact_check.py`, and code found its exact quote. Forums, GitHub and arxiv.org are not on the list, because anyone can write there.
2. The source is about the same version and condition as the wiki text.
3. The wiki text does not come from a private note. Your own notes can hold context that no public page has. A section with no link counts as not private, because its origin is not recorded.
4. The judge gives the same answer when A and B change places.
5. The edits touch only text that is on the page, and the wrong text is gone after them.

A correction copies the page first, so Undo works. The old sentence stays under "Corrections" with the date, the reason and the link.

**Privacy.** The search query comes only from the public post. Text from your wiki never goes to the search service. Some pages come from work notes.

**Labels on the page.** A claim gets a source link, "(author's view)" or "(unverified)". If one claim needs you, the whole post waits in the review queue with the evidence.

**Models.** Haiku 5.5 sorts the claims and judges each claim that the wiki does not disagree with. Sonnet 5.6 judges a disagreement, confirms each rejection, and writes the edits. Haiku cannot drop a claim alone, because it rejected a long true claim for one detail (E13). On claims without a disagreement, the two models gave almost the same answers, and Haiku costs about 14 times less in these runs. Sonnet 5.5 and Sonnet 5 have the same price as Sonnet 5.6, and one run of each gave similar results, so an older Sonnet saves nothing.

The table shows runs with one model for all judging. There were 3 rounds. In each round both models ran on the same code.

| | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|
| False claims caught, of 10 | 10, 10, 10 | 10, 10, 10 |
| Wrong wiki facts corrected, of 10 | 8, 6, 6 | 9, 7, 7 |
| Wrong corrections | 0 | 0 |
| Cost of one run | about $0.05 | $0.63 to $0.75 |

Most of the other wrong facts went to "ask". In one Haiku run, one was saved beside the correct fact. Sonnet alone ran once more: 10 caught, 9 corrected, 0 wrong. The mix of the two models ran twice: 10 caught, 8 and 9 corrected, 0 wrong. Those 2 runs stopped before the last 9 and 12 cases, because the Tavily credits ended.

**Test set.** 50 cases in `docs/fact-check/cases.json`: 10 true, 10 false, 10 where the wiki is wrong, 10 where the post is wrong, 6 where both are right, and 4 views. Gate: no wrong correction, and at least 8 of 10 false claims caught. One label was wrong at first: it gave the AWS Lambda limit as 15 minutes. The check answered 30 minutes, and the AWS page confirms it.

**Consequences.** The page shows which facts have a source. Each caught mistake becomes a new test case. Later, a weekly check of saved and rejected posts can propose rule changes. A change must first pass these cases.

**Given up.** More cost and time for each post. A new dependency: without Tavily credits, no post with a fact is saved. A view that sounds like a fact can miss the check, because the sorter decides first. New ideas often have no primary source yet, so many claims will say "unverified". Official docs can also be wrong or favor their own product. A wiki error that no post disagrees with stays hidden.

## ADR 12: Read the whole thread of the author

Status: accepted and built on 2026-12-22. Live when the branch is merged.

### Visual Level

Explainer for ADR 12 to ADR 15: [adr-12-15-whole-post.html](../visuals/adr-12-15-whole-post.html)

```mermaid
flowchart TD
    A[Take one bookmark] --> B[Ask for the thread of the post]
    B --> C{Did the thread load?}
    C -- no --> D[Mark the post failed and try the next night]
    C -- yes --> E{Is a post of this thread already handled?}
    E -- yes --> F[Skip it and record why]
    E -- no --> G[Join the posts of the author in order]
    G --> H[Judge the joined text]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,H old;
    class B,C,E,F,G new;
    class D bad;
```

Grey exists today, blue is new or changed, and red is the failure path. The job reads each post that the author added, and it reads no replies from other people.

**Context.** A **thread** is a post plus the replies that its author adds below it. Today the job reads only the post that you bookmarked. In your 18 handled bookmarks, 5 have one more post by the author. One of the 5 adds knowledge. The other 4 are promotion or a link.

**Options.** (a) The thread endpoint of fxtwitter, the free service that we use now. (b) X API search by conversation. It costs credit for each post, and I did not check how far back it goes. (c) No threads.

**Choice.** (a). In 4 of 4 tests it also found the first post when we started from the second one.

**Details.**

- Join only posts with the same author id.
- Tell the extractor to ignore promotion, such as "follow me" or a course offer.
- The ledger row stores the ids of all posts of the thread. If you bookmark two posts of one thread, the second is a skip.
- If two of them arrive in the same night, the Mac finds the second when it saves.
- The extractor reads the first 10,000 characters. A longer thread is cut, and the reason says so.

**Consequences.** One request replaces one request, so the cost does not change.

**Given up.** Useful replies from other people are lost. The job depends more on one free service with no guarantee. The longest thread in the test has 2 posts, so long threads are not proven.

## ADR 13: Take one point for each idea, and limit the searches of a night

Status: accepted and built on 2026-12-22. Live when the branch is merged.

### Visual Level

Explainer for ADR 12 to ADR 15: [adr-12-15-whole-post.html](../visuals/adr-12-15-whole-post.html)

```mermaid
flowchart TD
    A[Read the post] --> B[Write one point for each idea, 10 at most]
    B --> C[Keep the points that the post makes]
    C --> D[Sort the points into facts and views]
    D --> E{Are enough searches left tonight?}
    E -- no --> F[Leave the whole post for the next night]
    E -- yes --> G[Check each fact]
    G --> H[Save the points]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,C,D,G,H old;
    class B,E new;
    class F bad;
```

Grey exists today, blue is new or changed, and red is the failure path. A rich post can give 10 points, and a night has a fixed limit of searches.

**Context.** The extractor prompt asks for "EXACTLY 5 bullets" when a post has images. So a post about 7 RAG architectures lost 2 of them. The same rule can push a thin post to invent points. The source check of ADR 8 then removes them.

**Options.** (a) A higher fixed number. (b) One point for each distinct idea, from 1 to 10. (c) No limit.

**Choice.** (b), and only for saved posts. Your manual captures keep the rule of today.

**The search limit.** More points mean more paid searches. One night uses 30 searches at most, which is 60 Tavily credits or $0.48. The job counts the facts of a post before it searches. If they do not fit, the whole post waits. It is never saved half checked. Code cuts a list after 10 points, because the model once wrote 11.

| Case | Searches in a month | Credits | Cost after the 1,000 free credits |
|---|---|---|---|
| 5 facts each night | 150 | 300 | $0 |
| 10 facts each night | 300 | 600 | $0 |
| The limit each night | 900 | 1,800 | $6.40 |

**Also needed.** The insight table on a page shows 6 rows at most. It must show all points of the section. The answer limit of the extractor must rise from 1,800 tokens, or a 10 point answer can be cut.

**Consequences.** List posts keep all their items. Short posts can give one point.

**Given up.** Pages get longer. On a night with many facts, some posts wait. A waiting post is lost if 15 newer bookmarks arrive before its turn.

## ADR 14: A page summary says how sure it is

Status: accepted and built on 2026-12-22. Live when the branch is merged.

### Visual Level

Explainer for ADR 12 to ADR 15: [adr-12-15-whole-post.html](../visuals/adr-12-15-whole-post.html)

```mermaid
flowchart TD
    A[Add the labeled points to the page] --> B[Write the summary with their labels]
    B --> C{Did the model answer?}
    C -- no --> D[Keep the old summary]
    C -- yes --> E[Name views and unverified points as such]
    D --> F[Count the labels on the page in code]
    E --> F
    F --> G[Write the counts below the summary]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A old;
    class B,C,E,F,G new;
    class D bad;
```

Grey exists today, blue is new or changed, and red is the failure path. The model writes careful words, and code adds counts that the model cannot change.

**Context.** The summary at the top of the RAG page states 5 unverified points as facts. The cause is our prompt: it asks for "a confident statement of understanding". The chat and the search read this summary, so they can repeat an unverified claim as a fact.

**Options.** (a) Leave unverified points out of the summary. (b) Ask the model for careful words. (c) Add counts made by code. (d) Both (b) and (c).

**Choice.** (d). Option (a) would leave most new pages with no summary, because most claims of your posts are views or unverified.

Example:

> RAG designs trade latency for precision. One post argues that hybrid search finds exact terms better. This is not verified.
> *Claims on this page: 0 with a source, 5 unverified, 0 views, 9 not checked.*

"Not checked" means text from before the fact check.

**Model.** Haiku 5.5 writes the summary, with a strict rule for each sentence. I compared 2 models and 2 prompts on 4 pages, 2 tries each. The summary named its unproven claims this often:

| Model | First prompt | Strict prompt |
|---|---|---|
| Haiku 4.5 (before) | 5 of 8 | 6 of 8 |
| Haiku 5.5 (chosen) | 7 of 8 | 8 of 8 |

Haiku 5.5 also costs a tenth as much.

**Consequences.** You see at the top how far to trust a page. The line is correct even if the model ignores the instruction.

**Given up.** Summaries read less smoothly. The counts do not say which sentence is weak. Manual captures use the same summary code, so their wording changes too.

## ADR 15: Read all images, and say when a clip was not watched

Status: accepted and built on 2026-12-22. Live when the branch is merged.

### Visual Level

Explainer for ADR 12 to ADR 15: [adr-12-15-whole-post.html](../visuals/adr-12-15-whole-post.html)

```mermaid
flowchart TD
    A[Collect the photos of the thread] --> B[Read up to 8 photos]
    B --> C{Did at least one photo load?}
    C -- no --> D[Mark the post failed and try the next night]
    C -- yes --> E{Does the thread hold a clip?}
    E -- no --> F[Judge text and photos]
    E -- yes --> G[Judge text and photos, and note the clip]
    G --> H{Do they hold a useful claim?}
    H -- no --> I[Skip it and record that a clip was not watched]
    H -- yes --> J[Save it with the note: clip not watched]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,C,D,F old;
    class A,E,G,H,I,J new;
    class D bad;
```

Grey exists today, blue is new or changed, and red is the failure path. If a post has no photos, the first question does not apply.

**Context.** Today a post with 1,500 characters or more does not have its photos read. That rule saved money. With threads, more posts pass this length, and their photos often hold the content. A **clip** is a video in a post. 4 of your 18 handled bookmarks have one, from 38 to 261 seconds. The service gives no captions for them.

**Options for photos.** (a) Keep the length rule. (b) Read up to 8 photos of the thread each time.

**Choice for photos.** (b). Haiku 5.5 costs $0.10 for each million input tokens. I estimate less than $0.01 for 8 photos in up to 3 reads. This is not measured.

**Options for clips.** (a) Ignore them silently, as today. (b) Use the text and add a note. (c) Get the speech as text and read some frames.

**Choice for clips.** (b). ADR 16 replaced this choice. Option (c) needs a download, a speech model and more run time. Build it only if the notes show that you lose useful posts.

**Consequences.** You can see which posts need your own look.

**Given up.** The content of a clip stays out of the wiki. A post with a clip and no useful text is a skip.

## ADR 16: Read a video clip through its speech and its frames

Status: approved and built on 2026-12-22. It first read clips on GitHub on 2026-12-23. It replaces the choice for clips in ADR 15.

### Visual Level

Explainer for ADR 16 and ADR 17: [adr-16-17-video-clips.html](../visuals/adr-16-17-video-clips.html)

```mermaid
flowchart TD
    A[Find a video clip in the post] --> B{Is it 5 minutes or shorter?}
    B -- no --> C[Note that it was not watched]
    B -- yes --> D{Did the download work?}
    D -- no --> E[Try the post again the next night]
    D -- yes --> F{Can the file be read?}
    F -- no --> C
    F -- yes --> G[Write down the speech, if there is any]
    G --> H[Pick up to 12 different frames]
    H --> I[Judge post, speech and frames together]
    C --> I
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class I old;
    class A,B,D,F,G,H new;
    class C,E bad;
```

Grey exists today, blue is new or changed, and red is the failure path. A clip becomes text and pictures, and then the steps of today handle it.

**Context.** Claude reads text and images, not video. Today the job only notes the length of a clip. So a post whose content is in its clip is lost.

**Terms.** A **frame** is one picture of a video. A **transcript** is speech written as text. **Whisper** is a free speech model that runs on a normal computer.

**What I measured.** I used 5 technical clips from public posts and 2 of your bookmarks. The extractor was the one of the app.

| Case | Without the clip | With the clip |
|---|---|---|
| Explainer with speech, and a short post | Not useful, so it is a skip | 5 to 6 points in 7 of 7 tries |
| Silent demo, and a post that says almost nothing | Not tested, there is no content to read | 3 to 6 points in 9 of 9 tries |
| Silent demo, and a post that explains it | 7 points on average | 6 points on average, which is inside the normal variation |
| Rally and meme from your bookmarks | Rejected | Rejected |

The numbers that it read from one demo were all correct: 4 of 4. For the "says almost nothing" case I replaced the text of 3 posts with one sentence.

**Options.** (a) Speech only. (b) Speech and frames. (c) Send the video to Gemini, which accepts video in one call. (d) Keep the note of today.

**Choice.** (b) for each clip up to 5 minutes. One rule for all clips is simpler than a rule for each type. Option (a) loses silent demos. It also loses exact numbers that only the screen shows. Option (c) needs one more paid service, and it leaves no transcript to check a claim against.

**Details.**

- Take the 720p file. Text on the 360p file is too small.
- Use the Whisper model `base`. It is about 140 MB. The larger model `small.en` made fewer errors, but it took twice as long, and it failed on clips that are not in English.
- A filter removes parts with no speech first. Without speech, the transcript is empty.
- Look at one frame for each second. Keep the frames that differ most, 12 at most.
- If a post has several clips, read them in order until 5 minutes are used. Note the rest.
- Tell the extractor that the transcript is automatic and can mishear names. In the test it wrote "Matt" for "mat".
- Keep the transcript in the source record, so you can check a point.
- If a post has several clips, they share the 12 frames.

**Cost.** No fee for the speech. One call with 12 frames has about 20,000 tokens, which is $0.002. A post needs 2 to 4 such calls, so less than 1 cent. Speech for a clip of 217 seconds took 5 to 10 seconds on this Mac. The GitHub machine is slower, and I have not measured it.

**Consequences.** Posts whose content is in a clip can enter the wiki. The fact check, the labels and the limit of 30 searches stay the same.

**Given up.** A fast action between two seconds can be missed. A point does not name its time in the clip. Clips over 5 minutes stay unread.

## ADR 17: Open video files in a separate process that has no keys

Status: approved and built on 2026-12-22. It first ran on GitHub on 2026-12-23.

### Visual Level

Explainer for ADR 16 and ADR 17: [adr-16-17-video-clips.html](../visuals/adr-16-17-video-clips.html)

```mermaid
flowchart TD
    A[Download the clip from the video server of X] --> B{Is it from that server and under 100 MB?}
    B -- no --> C[Note that the clip was not watched]
    B -- yes --> D[Start a second process without any keys]
    D --> E{Did it finish in 5 minutes?}
    E -- no --> C
    E -- yes --> F[Read back the transcript and frames]
    F --> G[Judge the post]
    C --> G
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class G old;
    class A,B,D,E,F new;
    class C bad;
```

Grey exists today, blue is new or changed, and red is the failure path. The process that opens the video cannot read a key from its own environment.

**Context.** A video file comes from a stranger. The software that opens it is large, and such software has had security bugs. The night job holds your keys.

**Options.** (a) Open the video inside the night job. (b) Open it in a second process with an empty environment. (c) Open it in a second GitHub job that has no secrets.

**Choice.** (b). I tested the speech step with an empty environment on Python 3.9, and it works.

**Also needed.** 27 new packages with exact versions, in their own file. The newest version of the video package `av` breaks Whisper, so `av` stays at 15.1.0. The time limit of the night job rises from 20 to 45 minutes. The model has a fixed revision.

**Consequences.** The hourly job on your Mac does not need the new packages. Only `--save` and `--dry-run` on the Mac need them. Without them, a post with a clip fails and is tried again. It is never judged without its clip because a package is missing.

**Given up.** This is not a full wall. Both processes run as the same user, so a strong attack could still reach the first one. Option (c) is safer, but the clips must then pass between two jobs in a public repository, encrypted. More packages also mean more code to trust.

## ADR 18: The Mac starts the night job when GitHub is late

Status: on hold since 2026-12-23. No code is written. ADR 20 comes first. If you build this later, use the start time of ADR 20 in place of 3:17 am.

### Visual Level

Explainer for ADR 18 and ADR 19: [adr-18-19-late-night-job.html](../visuals/adr-18-19-late-night-job.html)

```mermaid
flowchart TD
    A[Mac does its hourly check] --> B[Add waiting results and send the wiki copy]
    B --> C{Did a run start since 3:17 am?}
    C -- yes --> D[Do nothing more]
    C -- no --> E[Ask GitHub to start the job]
    E --> F{Did GitHub accept?}
    F -- yes --> G[Add the results at the next hourly check]
    F -- no --> H[Write it in the log and try again in 1 hour]
    C -- no answer --> H
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,G old;
    class C,D,E,F new;
    class H bad;
```

Grey exists today, blue is new, and red is the failure path. The Mac already checks each hour, so it only gets one more question to ask.

**Context.** GitHub does not promise a start time for a scheduled job. Its docs say that a job can be late, or dropped, when GitHub is busy. On 2026-12-23 the job was more than 4 hours late when I looked.

**Terms.** A **schedule** is the time in the workflow file: 08:17 UTC, which is 3:17 am in New York in winter and 4:17 am in summer. A **dispatch** is a request to start the job now. The "Run workflow" button on GitHub sends one. A **slot** is the last 08:17 UTC that has passed.

**Evidence.** Your weekly job in another repo has 37 scheduled runs. GitHub skipped none of 37 weeks. The delay was 0.4 to 15 hours, with a median of 2.1 hours. In the last 8 weeks it was 4.5 to 15 hours, with a median of 6.6 hours. I also ran the query for "runs since the slot" in the same environment as the hourly job. It found the run of today, and nothing for a future time.

**Options.**

| | Option | Problem |
|---|---|---|
| a | Set the schedule earlier, for example 6:17 pm | One line of change, and it also helps with the Mac asleep. But the delay moves between 0.4 and 15 hours. On a fast day, bookmarks of the evening wait one more day. |
| b | Add more times to the schedule | GitHub can be late for each of them. |
| c | Let the Mac start the job if no run exists since the slot | It works only while the Mac is awake. |
| d | Use a timer service from another company | One more account that holds a GitHub key. |

**Choice.** (c), and the schedule of GitHub stays. The Mac covers a late timer. The timer covers a sleeping Mac.

**Rules.**

1. The Mac asks GitHub for any run since the slot. A run that waits, runs, failed or was started by hand counts too. So a job that crashes does not start again each hour.
2. The start comes after the Mac sends the wiki copy. So the job always reads the newest wiki.
3. A failed start never stops the hourly work. It goes to the log. The notice after 3 days without results stays.

**Consequences.** With the Mac awake at night, results arrive about 1 to 2 hours after 3:17 am. If the Mac wakes at 8 am, it starts the job at once and adds the results about 1 hour later. The Mac uses the `gh` sign-in that it already uses for the encrypted files. That sign-in may start workflows, because I started one with it today.

**Given up.** If the Mac sleeps all night, results still come late. The start time is now in two files, the workflow and `nightly.py`. A test compares them. `gh` has two accounts on this Mac, and the start fails if the other one is active. The exchange of files would fail then too.

## ADR 19: A late timer stops if the night is already done

Status: on hold since 2026-12-23, together with ADR 18. No code is written.

### Visual Level

Explainer for ADR 18 and ADR 19: [adr-18-19-late-night-job.html](../visuals/adr-18-19-late-night-job.html)

```mermaid
flowchart TD
    A[Job starts on GitHub] --> B{Did the timer start it?}
    B -- no --> E[Read and judge the new bookmarks]
    B -- yes --> C{Are there results since the last 3:17 am?}
    C -- yes --> D[Stop and spend nothing]
    C -- no --> E
    E --> F{Did the job finish?}
    F -- yes --> G[Store the encrypted results]
    F -- no --> H[GitHub sends an email and a later run tries again]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,E,F,G old;
    class B,C,D new;
    class H bad;
```

Grey exists today, blue is new, and red is the failure path. A start by hand or by the Mac always does the work.

**Context.** After ADR 18, the Mac starts the job first on most nights. The timer of GitHub still fires hours later. Each run has its own limit of 30 searches, which cost up to $0.48. So two runs could spend $0.96 in one night and break the rule "one night never uses more than 30 searches".

**Options.** (a) Accept two runs. (b) Remove the schedule. (c) The job stops if the timer started it and results exist since the slot.

**Choice.** (c). `from-cloud.enc` already holds the time of the last results. GitHub tells the job what started it, in the variable `GITHUB_EVENT_NAME`. So the workflow file does not change.

**Consequences.** If the first run crashed, no results exist, so the late timer tries again. That second try is useful.

**Given up.** A late timer no longer collects the bookmarks of that morning. They wait for the next night. If a run crashes after its searches, the second try can still pass 30 searches. A start by hand can also pass it, because you asked for it. If X refused the first run, the timer does not try again that day, because an error also counts as a result.

## ADR 20: Start the night job at 10:37 pm

Status: approved by the owner on 2026-12-23.

### Visual Level

```mermaid
flowchart TD
    A[Timer is set for 10:37 pm] --> B{Does GitHub start it?}
    B -- yes, often hours late --> C[Judge the new bookmarks]
    B -- no, dropped --> D[Bookmarks wait for the next night]
    C --> E[Store the encrypted results on GitHub]
    E --> F{Is the Mac awake?}
    F -- yes --> G[Add the results within 1 hour]
    F -- no --> H[Results wait until the Mac wakes]
    H --> G
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class B,C,E,F,G,H old;
    class A new;
    class D bad;
```

Grey exists today, blue is changed, and red is the failure path. Only the start time changes.

Level 3 is skipped. This chart already shows all steps of today and each failure path.

**Context.** The timer was set for 3:17 am. GitHub is often hours late (see the evidence in ADR 18), so results could come after the morning.

**Options.** (a) About 6 pm. (b) 10:37 pm. (c) Let the Mac start the job (ADR 18).

**Choice.** (b), which is 03:37 UTC. In summer it is 11:37 pm. The recent median delay of 6.6 hours gives a start at about 5 am. The job also sees the bookmarks of the evening. The minute 37 avoids the start of the hour, when GitHub is busy.

**Consequences.** The Mac can stay off at night. No Python code changes.

**Given up.** The delay itself does not change. The recent range of 4.5 to 15 hours gives a start between about 3 am and 1:30 pm, so some results still miss the morning. The other job of the owner is set for 8 am Eastern in winter and is late too, so nothing shows that 3 am is a worse hour. Option (a) gives more time for a delay, but it misses the evening. If results are often late after 2 weeks, build ADR 18.
