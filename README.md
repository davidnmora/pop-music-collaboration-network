# Pop Music Social Network

Who has shared a credit on a Billboard hit, from 1958 to today, drawn as a constellation that
grows over time. Artists are nodes and collaborations are links.

**Live:** https://davidnmora.github.io/pop-music-social-network/ (rebuilt and published by GitHub Actions on every
push to `main`). Decisions and remaining work are in [PLAN.md](PLAN.md); current state is in [PROGRESS.md](PROGRESS.md).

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
