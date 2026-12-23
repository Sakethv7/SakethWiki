# Saved Posts Pipeline: Interfaces

## Visual Level

```mermaid
flowchart TD
    A[Night job] --> B[Write ledger, report and brief]
    B --> C[Dashboard reads them]
    C --> D{What do you do?}
    D -- undo a save --> E[Restore the old page]
    D -- send LinkedIn text --> F[Queue it for tonight]
    D -- dismiss --> G[Close the post]
    E --> H{Did the page change since?}
    H -- yes --> I[Refuse the undo]
    H -- no --> J[Page is restored]
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,D,E,F,G,H,J new;
    class I bad;
```

All steps are new: blue is the normal path and red is a refusal. The job and the app share files and never call each other.

## Command line

Built:

```
backend/venv/bin/python backend/saved_posts.py --x-login              # once: Authorize on X, type the PIN
backend/venv/bin/python backend/saved_posts.py --dry-run --limit 15
backend/venv/bin/python backend/saved_posts.py --save --limit 15     # add the useful ones not judged before
backend/venv/bin/python backend/saved_posts.py --undo <post id>
```

Each run prints one block per bookmark: the action, the title, the page and the reason. `--dry-run` writes no page, queue item or ledger row. Model calls still add rows to the usage logs in `_wiki/meta/`.
`--x-login` changes only the two access token lines in `.env` and never prints the token.
Exit code 1 means that X refused the request, the credit is used up, or the keys are missing. One bad post prints `failed` and does not stop the run.

Night job, built:

```
backend/venv/bin/python backend/nightly.py --setup    # once, on the Mac
backend/venv/bin/python backend/nightly.py --apply    # the Mac runs this each hour
python backend/nightly.py --cloud                     # GitHub Actions runs this at night
```

`--setup` makes `WIKI_SYNC_KEY` in `.env`, stores 7 secrets in GitHub, creates the draft release `wiki-sync`, sends the first wiki copy, and installs the hourly LaunchAgent. It never prints a secret.
`--cloud` exits with 1 if X fails or the job fails, so GitHub sends an email.

`to-cloud.enc` holds `{relative path: text}`. `from-cloud.enc` holds `{"ran_at", "error", "results"}`. Each result is the output of `review_post`.

## Files

All files are in `_wiki/meta/`, except the encrypted assets.

| File | Contents |
|---|---|
| `saved_posts.jsonl` | The ledger, one row per event. The last row of a post id counts |
| `nightly-reports/<date>.json` | One report per run |
| `topic-briefs/<date>.json` | One brief per day |
| `replaced/` | Archive copies (exists today) |
| `to-cloud.enc`, `from-cloud.enc` | Encrypted release assets on GitHub (stage 3) |

### Ledger row

```json
{
  "ts": "2026-12-22T14:00:00",
  "id": "1870000000000000000",
  "url": "https://x.com/i/status/1870000000000000000",
  "action": "append",
  "title": "...",
  "page": "kv-cache",
  "file": "_wiki/cs/kv-cache.md",
  "archive": "_wiki/meta/replaced/kv-cache-20261222-140000.md",
  "hash": "sha256 of the page after the save",
  "reason": "3 new claim(s) on 'kv-cache'"
}
```

`action` is `create`, `append`, `skip`, `hold` or `undone`. A skip row has no page fields. A failed post gets no row, so the next run tries it again.

### Topic brief

```json
{
  "date": "2026-12-23",
  "page": "kv-cache",
  "format": "design_review",
  "theme": "Why decoding is limited by memory",
  "points": ["3 to 5 short points"],
  "body_md": "Problem, parts, flow diagram, trade-off, what breaks first",
  "new_from_saves": [{"claim": "...", "url": "https://x.com/..."}],
  "from_the_web": [{"title": "...", "url": "...", "why": "..."}],
  "read_next": {"title": "...", "url": "..."}
}
```

`format` is one of `design_review`, `what_changed`, `compare`, `read_this`, `coding`.

## Python functions

```python
def fetch_bookmarks(limit: int) -> list[str]: ...           # stage 1, post URLs, newest first
def review_post(url: str) -> dict: ...                      # stage 1, no writes
def post_images(url: str) -> list[dict]: ...                 # stage 1, up to 8 photos, base64
def pick_page(item: dict) -> tuple[Optional[str], float]: ...  # page_match.py, page or None
def build_report(item: dict, pick=pick_target) -> dict: ...  # capture_compare.py, `pick` is new
def collect_x(ledger: dict) -> int: ...
def collect_linkedin(inbox: Path, ledger: dict) -> int: ...
def decide(verdict: str, band: str) -> str: ...             # stage 1, "create" | "append" | "hold" | "skip"
def undo(post_id: str) -> dict: ...
def pick_topic(day: date, ledger: dict, recent: list[str]) -> str: ...
def build_brief(day: date, slug: str) -> dict: ...
```

`pick_page` raises if the model gives no answer. `build_report` turns that into the band `unknown`, so the post is held.

`decide` is pure: it reads no files and calls no model. Tests cover every row of the ADR 4 table.

## HTTP endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/saved-posts/last-run` | Report of the newest run |
| GET | `/saved-posts?state=waiting_text&limit=50` | Posts in one state, newest first |
| POST | `/saved-posts/{id}/text` | Add text or images to a waiting post |
| POST | `/saved-posts/{id}/dismiss` | Close a waiting post |
| POST | `/saved-posts/{id}/undo` | Undo an automatic save |
| GET | `/topic-brief?date=YYYY-MM-DD` | The brief, today by default |

### Changed endpoints

- `GET /revision/today`: `topic` comes from the brief when one exists. The shape does not change, so the Mac app needs no change.
- `POST /ingest`: a LinkedIn link with text or an image is not fetched. The link is stored as the source only.

### Errors

| Status | `error` | Meaning |
|---|---|---|
| 404 | `not_found` | No such post or brief |
| 409 | `page_changed` | The page changed after the save, so undo is refused |
| 409 | `wrong_state` | The post is not in a state that allows this action |
| 422 | `no_text` | The request has no text and no image |

### Fact check

```python
# fact_check.py, writes nothing
def check_post(title: str, claims: list[dict], post_text: str, private_quote) -> list[dict]: ...
def page_edits(page: str, fact: dict, private_quote) -> list[dict]: ...   # [] if an edit is not safe
```

```json
{
  "claim": "...",
  "kind": "fact",
  "post": "supported",
  "wiki": "contradicted",
  "why_different": "one_is_wrong",
  "version": "17",
  "source_url": "https://www.postgresql.org/docs/current/transaction-iso.html",
  "quote": "exact text from that page",
  "action": "correct_wiki"
}
```

`kind` is `fact` or `view`. `post` and `wiki` are `supported`, `contradicted` or `not_settled`. `wiki` is null if the page does not disagree.
`why_different` is `one_is_wrong`, `version`, `condition`, `meaning`, `both_wrong` or null.
`action` is `save`, `save_as_view`, `save_unverified`, `save_both`, `leave_out`, `correct_wiki` or `ask`.

### Whole post

#### Visual Level

```mermaid
flowchart TD
    A[Call read_thread] --> B{Did it return posts?}
    B -- no --> C[Raise an error, so the post fails]
    B -- yes --> D[Pass text, photos and clip length to the extractor]
    D --> E[Return points and thread ids]
    E --> F[Write the ledger row with the ids]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,D,E,F new;
    class C bad;
```

Blue is new and red is the failure path. The ledger row gets two new fields, and old rows stay valid.

```python
# saved_posts.py
def read_thread(url: str) -> list[dict]: ...          # posts of the author, oldest first. Raises if none load
def handled_with(post_id: str, thread: list[str]) -> str | None: ...   # another post of the thread that was handled
# main.py
def _extract_with_sonnet(text, images, url, pages, user_notes=None, bullet_rule_override: Optional[str] = None) -> dict: ...   # None keeps the rule of today
# fact_check.py
def reserve_searches(count: int) -> bool: ...         # False if the limit of the night is reached
# wiki_writer.py
def trust_line(page: str) -> str: ...                 # counts labels in code
```

New fields of a ledger row:

| Field | Type | Contains |
|---|---|---|
| `thread` | list of str | Ids of all posts that were read |
| `clip_seconds` | int | Length of the clips that were not watched, or 0 |

The public log gets one new count: `waiting_for_searches`. It holds no text.

### Video clips

#### Visual Level

```mermaid
flowchart TD
    A[Call read_clip with a file] --> B[Start clips.py without keys]
    B --> C{Did it return JSON in time?}
    C -- no --> D[Return nothing, so the clip gets a note]
    C -- yes --> E[Return the transcript and the frames]
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A,B,C,E new;
    class D bad;
```

Blue is new and red is the failure path. The helper has one input, a file, and one output, JSON. If the helper itself does not work, `read_clip` raises an error and the post is tried again.

```bash
python backend/clips.py <video file> --frames <n>   # prints JSON, needs no key
```

```json
{"language": "en", "transcript": [{"at": 15, "text": "..."}], "frames": ["<base64 JPEG>"]}
```

```python
# saved_posts.py
def read_clip(path: Path, frames: int) -> dict | None: ...           # None if the file cannot be read, crashes the helper or takes over 5 minutes
def clip_material(posts: list[dict]) -> tuple[str, list[dict], int]: ...   # (text, frames, seconds not watched). Raises on a network error
```

`clip_seconds` in the ledger keeps its meaning: the seconds that were not watched. A new field `clip_watched` holds the seconds that were read. The item field `clip_transcript` holds the text that goes into the source record. The helper prints `null` for a file that it cannot read.

### Late start

On hold since 2026-12-23, with ADR 18 and ADR 19. None of these functions exist.

#### Visual Level

```mermaid
flowchart TD
    A[Hourly check calls start_if_missed] --> B[Read the run list]
    B --> C{Is the list empty?}
    C -- no --> D[Return False]
    C -- yes --> E[Send the start request]
    E --> F[Return True]
    B -- gh fails --> G[Log the error type]
    E -- gh fails --> G
    classDef old fill:#e7e5e4,stroke:#78716c,color:#000;
    classDef new fill:#bfdbfe,stroke:#1d4ed8,color:#000;
    classDef bad fill:#fecaca,stroke:#dc2626,color:#000;
    class A old;
    class B,C,D,E,F new;
    class G bad;
```

Grey exists today, blue is new, and red is the failure path. All calls go through `gh`, as they do today.

```python
# nightly.py, on hold with ADR 18 and ADR 19
START_UTC = time(3, 37)   # the same time as the cron line in nightly.yml
def last_slot(now: datetime) -> datetime: ...        # the last START_UTC at or before now
def start_if_missed(now: datetime) -> bool: ...      # True if it started the job. Raises RuntimeError if gh fails
def already_ran(earlier: dict | None, now: datetime) -> bool: ...   # True if the timer started this run and results exist since the slot
```

```
gh run list --workflow nightly.yml --created ">=<slot>" --limit 1 --json databaseId
gh workflow run nightly.yml --ref main
```

`--apply` catches the error of `start_if_missed`, prints its type and still exits with 0. If it starts the job, it adds `started the night job` to its log line. `--cloud` prints `{"already_ran": true}` and exits with 0 when it stops early.

## Invariants

1. A post id appears once in the ledger.
2. The job never changes a page without an archive copy of it.
3. The job never saves a `conflict` or `unknown` clip.
4. A dry run writes nothing to pages, the queue or the ledger.
5. The job makes no request to `linkedin.com`.
6. Every link in a brief comes from your pages, your saves or the search results.
7. No readable wiki text, bookmark or brief leaves the Mac or the job. This includes the public Actions log.
8. Each cloud file has one writer.
9. Text from the wiki never goes to the search service.
10. The wiki never corrects a page without a checked quote from a primary source.
11. One night never uses more than 30 searches. A second run in the same night, for example by hand, has its own limit.
12. A post is never saved with part of its facts unchecked because of the limit.
13. The process that opens a video gets no keys.
14. The public log never holds a transcript or a frame.

## Access from the phone

New endpoints stay local to the Mac. `/ingest` is already open to the network for the iPhone Shortcut, so LinkedIn text can use it now. The phone change will decide how the phone reads the brief.

## Open questions

1. `/ingest` accepts any device on the same network with no password. Should it accept only Tailscale addresses before you use it daily?
