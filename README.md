# Pop Music Social Network

Who has shared a credit on a Billboard hit, from 1958 to today, drawn as a constellation that
grows over time. Artists are nodes and collaborations are links.

**Status:** the graph, group membership and a working site with smooth motion through time are built; polish and
release are next. Decisions and remaining work are in [PLAN.md](PLAN.md); current state is in [PROGRESS.md](PROGRESS.md).

- `pipeline/`: a repeatable pipeline from Hot 100 chart data to a collaboration graph, for any Top N.
- `web/`: the interactive site, and the layout scripts in `web/scripts/`.

## Related repos

| Repo | Relation |
|---|---|
| [hot100](https://github.com/davidnmora/hot100) | **Upstream.** Weekly chart and `song_id`, pinned by `HOT100_VERSION` in `pipeline/config.py`; downloaded, so no sibling folder is needed. Songs are keyed by its `song_id`, so the graph joins with pop-lyrics and love-song-labels. |
| [love-song-labels](https://github.com/davidnmora/love-song-labels), [billboard-lyric-exploration](https://github.com/davidnmora/billboard-lyric-exploration) | **Upstream, snapshots only.** `make seed` copies older credit splits and the gender table into `data/seed/`; the build reads only those copies. |

## Run the app locally

The graph and its layouts (`web/public/data/graph.json`, `layout.json`, `layout.bin`) are committed, so the site runs without
Python or a rebuild. Needs Node 20 or later.

```
cd web
npm ci                # once: install packages
npm run dev           # start the site, then open the address it prints (http://localhost:5173 by default)
```

From the repo root, `make dev` does the same once packages are installed. If port 5173 is taken, Vite picks the next
free port and prints it. Stop the server with Ctrl+C.

To try a production build: `npm run build` writes static files to `web/dist`, and `npm run preview` serves them
(http://localhost:4173). After `make graph` changes the data, reload the page to see it.

In the app: press space or ▶ to play, drag the timeline handles to pick an era, search for artists, click stars to
select them, use **Members** to show or hide group membership, and **Moving / Fixed** to let artists move through
the years or keep each in its final place.

## Rebuild the graph

Needs Python 3.9 or later and Node 20 or later.

```
make setup            # once: virtual environment and packages
make graph TOP_N=20   # download charts, rebuild, write graph.json, the layouts and the build report
make dev              # open the site locally (http://localhost:5173)
make site             # build the static site to web/dist
```

`make graph` makes no AI calls. It reads the committed tables in `data/curated/` and writes
`web/public/data/graph.json`, the layouts and `data/build/report.md`. `make check-rebuild` confirms two rebuilds are
identical; `make check-motion` shows how far artists move each year.

If new chart weeks bring credits or names the curated tables don't cover, the build stops and says what to do:

1. Credits to split are written to `data/work/queue/credits.jsonl`. Two independent agents answer them using
   `pipeline/prompts/split_credits.md` (`python -m pipeline.batches split|join` cuts and joins batches);
   `make review-credits` accepts agreements and writes disagreements to a disputes file, which an agent settles
   with `pipeline/prompts/adjudicate_credits.md`. Doubtful answers are listed in `data/curated/doubtful_*.csv` for a
   person to settle with an override; the file exists only while something is open.
2. Billed names without an artist id go to `data/work/queue/aliases.jsonl`, answered the same way with
   `pipeline/prompts/aliases.md`, then `make review-aliases`.

3. Membership (which artists belong to which groups) is refreshed by hand when artists change: `make membership-wikidata`
   fetches Wikidata claims and writes `data/work/queue/membership.jsonl`; two agents answer it with
   `pipeline/prompts/membership.md`, joined into `data/curated/ai/membership_pass{1,2}.jsonl`; `make review-membership`
   accepts agreements and sends disputes to `pipeline/prompts/adjudicate_membership.md`.

Hand corrections go in `data/curated/overrides.csv` and always win. Kinds: `credit` (a split, `Name:role|Name:role`),
`alias` (name to artist id), `drop` (a name that is not an act), `groups` (credits that list alternate versions,
`A;B|A;C`), `display` (artist id to display name), and `member` (`member_id>group_id`, value `start-end` to add or `drop`).

## Data

| Path | What |
|---|---|
| `data/seed/` | Snapshots of the older credit splits, gender table and hand-fix sheets (`make seed` refreshes them; sheet addresses come from `.env`) |
| `data/curated/credits.csv` | Every multi-artist credit: artist, position, role, source |
| `data/curated/aliases.csv` | Every billed name and its artist id |
| `data/curated/membership.csv` | Member, group, years, source (Wikidata and/or AI), source link |
| `data/curated/artists.csv` | Artist id, display name, type; gender is `unknown` for now (a TODO in PLAN.md) |
| `data/curated/overrides.csv` | Hand corrections, each with a reason |
| `data/curated/ai/` | Raw answers of each AI pass, kept for audit |
| `data/build/report.md` | Counts, compared with the last build, and near-duplicate names |

New chart weeks: bump `HOT100_VERSION` and run `make graph`. Only derived facts are committed.
