# Pop Music Social Network

Who has shared a credit on a Billboard hit, from 1958 to today, drawn as a constellation that
grows over time. Artists are nodes and collaborations are links.

**Live:** https://davidnmora.github.io/pop-music-social-network/ (rebuilt and published by GitHub Actions on every
push to `main`). Decisions, settled rules and remaining work are in [PLAN.md](PLAN.md).

- `data/input/`: who is on each song, artist ids and group membership, committed; written by the private data repo.
- `pipeline/`: a repeatable pipeline from `data/input/` to a collaboration graph, for any Top N.
- `web/`: the interactive site, and the layout scripts in `web/scripts/`.

## Related repos

| Repo | Role |
|---|---|
| [foundational-billboard-hits-data](https://github.com/davidnmora/foundational-billboard-hits-data) (private) | Builds every dataset: weekly chart, lyrics, love-song labels, artists (images planned). Writes each consumer's input files. |
| [pop-love-songs](https://github.com/the-pudding/pop-love-songs) | Consumer. The live Pudding piece, "Is the Love Song Dying?"; its data file comes from `make piece`. |
| [lyric-viz](https://github.com/davidnmora/lyric-viz) | Consumer. 2023 prototype: one point per lyric line of Top 10 hits (not maintained). |

Archived origin (GitHub only): `hot100` (now `charts/` in the data repo), `pop-lyrics` (`lyrics/`), `love-song-labels`
(`labels/`) and `billboard-lyric-exploration` (the first release's pipeline, 2023-24).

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
select them, hover one for its network stats, open **Rankings** for the most central artists of the era, **Story** for a
guided walk, **Faces** to show photo cut-outs where there are any, use **Members** to show or hide group membership, and **Moving / Fixed** to let artists move through
the years or keep each in its final place.

## Rebuild the graph

Needs Python 3.9 or later and Node 20 or later.

```
make setup            # once: virtual environment and packages
make graph TOP_N=20   # read data/input, write graph.json, the layouts and the build report
make dev              # open the site locally (http://localhost:5173)
make site             # build the static site to web/dist
```

`make graph` makes no AI calls and downloads nothing. It reads the committed `data/input/` and writes
`web/public/data/graph.json`, the layouts and `data/build/report.md`. `make check-rebuild` confirms two rebuilds are
identical; `make check-motion` shows how far artists move each year.

New chart weeks, credit splits, aliases and membership are handled in the private data repo (its `artists/` folder);
run `make network` there to refresh `data/input/`, commit it here, then `make graph`. Hand corrections and the AI
answers live there too.

## Data

| Path | What |
|---|---|
| `data/input/` | Received from the private data repo: `catalog_top{N}.csv` (songs), `credits_top{N}.csv` and `credit_artists_top{N}.csv` (who is on each song; its `version` column is 0 for a single version, 1, 2, ... for each alternate version of an "X Featuring A Or B" credit), `aliases.csv` (`display_name` already has the display overrides applied, e.g. ye → Kanye West), `artists.csv`, `membership.csv` and `membership_scope.csv`, `chart_weeks.csv`, `meta.json` |
| `web/public/faces/`, `web/public/data/faces.json` | Received from the private data repo's `make network-faces`: 256 px WebP heads and their source, license and author |
| `data/build/report.md` | Counts, compared with the last build, and near-duplicate names |

## Developer notes

- Dimming: `FrameState.dim` (0..1) grades how far the unlit fade. A hover alone targets 0.65 after a 220 ms pause (leaving lets go at once, then fades), a
  selection or story 1; `App.svelte` eases toward it (`DIM_TAU`) and keeps the last lit set while fading out.
- Metrics: `bridge` and `reach` keep their keys (URL `rank=`, stories) but show as "Go-between" and "Closeness";
  `METRICS[].term` holds the precise graph term for tooltips.
- Hits vs collaborators: `web/src/lib/Scatter.svelte`, a log-log plot for the era (faces where there is one); click selects.
- Face ids (`loadFaceIds`) load at start for the tooltip, search and detail panel, whatever the Faces switch says.
- Deploy: `.github/workflows/pages.yml` builds `web/` from the committed data and publishes it; no Python in CI.
- URL state: `from`, `to`, `a` (artist ids), `layout=fixed`, `members=0`, `mode=drift`, `speed` (years per second: 2, 5 or 10), `rank=<metric>`, `story=<id>` + `step=<n>`, `faces=1`; any of them skips the opening.
- Credits, artists and membership are no longer built here: `foundational-billboard-hits-data` `make network` writes `data/input/`. A rebuild from it was byte-identical to before the move (graph.json md5 bde3855f…, layout.json 21e6b9aa…).
- Python 3.9 in `.venv`; Node 20 in `web/` (TypeScript pinned to 5 for svelte-check).
- `graph.json`: `nodes` (id, name, billedNames, type, gender, firstCollab, lastCollab, collaborators, collabSongs, hits (debut dates of all Top N hits, solo included),
  points, short, chartYear),
  `links` (source, target, songs), `membership` (member, group, start, end), `songs` (id, title, credit, debut,
  firstTopN, peak, weeks, weeksTopN, artists with id, role and billed name).
- Layout: `web/scripts/layout.mjs` writes the fixed layout (`layout.json` `positions`) and the keyframes
  (`layout.bin`, indexed by `layout.json` `keyframes`). Knobs: `TO_FINAL=0.2 STAY=0.25 CAP=0.03 make layout`.
  `make check-motion` prints movement per year.
- Site: node positions are mutable; `App.svelte` sets `node.x/y` every frame, so anything derived from positions is
  computed on the fly (`controlPoint`, the hover quadtree). Hold `GNode` objects in `$state.raw`, not `$state`.
  The renderer draws one `FrameState`, so it can be swapped later.
- Stats: `web/src/lib/stats.ts` `eraStats(view)` computes collaborators, shared songs, bridge (betweenness) and reach
  (harmonic closeness) for the artists in the era, about 30 ms on the whole era, so `App.svelte` computes it only while
  something shows it and at most every 350 ms during play.
- Stories: `web/src/lib/stories.ts` holds the steps (era, optional play, highlights, links, camera, ranking);
  `storyPlayer.svelte.ts` and `Story.svelte` run them. The figures in the narration are written by hand from the
  charts through December 2026: recheck them against the Rankings panel after a data refresh.
- Faces: `web/public/faces/*.webp` and `web/public/data/faces.json` come from the data repo's `make network-faces`
  (also run by `make network`). `web/src/lib/faces.ts` loads them only when the Faces switch is first turned on; photo
  credits (author, license, source) are listed in About.
- If new chart weeks add names, the alias step in the private repo checks them only by rule unless the alias passes are rerun.
- `data/input/overrides.csv` is gone: alternate-version groups arrive as the `version` column of `credit_artists_top{N}.csv`
  and display names (ye -> Kanye West) are already in `aliases.csv`. `load_overrides` removed.
- Source label in `meta.json` / graph.json is now `davidnmora/foundational-billboard-hits-data charts/ (through <date>)`.
  Nothing else in graph.json or layout.json changed (checked with the meta source normalized).
- Rankings has a fifth measure, `eigenvector` (Eigenvector centrality, 0..1 shown as 0-100): power iteration on A + I in `stats.ts`; artists outside the largest cluster score near 0. Whole-range top 5: Lil Wayne, Drake, Kanye West, Nicki Minaj, Jay-Z.
