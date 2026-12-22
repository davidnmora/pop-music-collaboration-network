# Progress

The source of truth for where the project stands. A fresh session reads this file, then [PLAN.md](PLAN.md).
Stage-by-stage detail is in the git history.

**Now:** the credit, alias, artist and membership steps moved to the private data repo (`artists/`); this repo reads `data/input/`. Stages 1–5 done; the site is live at https://davidnmora.github.io/pop-music-social-network/ and redeploys on every push to `main`. Nothing waits on David. Optional polish is listed in PLAN.md; gender is a low-priority TODO.

| Stage | State | Result |
|---|---|---|
| 1. Correct graph | done | Top 20: 1,094 artists, 1,644 links, 1,310 collaborative songs (`data/build/report.md`) |
| 2. Working prototype | done | Canvas renderer, era selector, play (Grow / Drift), search, hover |
| 3. Membership | done (now built in the private repo) | 151 membership links (95 also in Wikidata), dotted tethers with a switch |
| 4. Smooth motion | done | 70 yearly keyframes within the movement targets; Moving / Fixed switch; bloom-in |
| 5. Polish and release | done | Anchor labels, detail panel, shareable URL, opening, About, phone layout, GitHub Pages |
| 6. Stats, stories, faces | done (2026-12-20) | Per-era network stats and Rankings panel; story player and a first story; Faces toggle (107 heads from the data repo) |
| 7. UI pass | done (2026-12-21) | Title "Pop Star Collabs"; no song ticker; gentle delayed hover dim; grouped player, big Play and timeline handles, Options menu (no Story or Reset view buttons; Slow, Medium, Fast speeds); stars and threads toned down under Faces; Go-between / Closeness names; story card shows a top 3 instead of the Rankings panel; richer search and tooltip |
| Gender | TODO, low priority | Every node `unknown` |

## Rules settled with David

These refine the decisions in PLAN.md and are already applied in the data.

- A person billed with their band is split ("Gerry And The Pacemakers" is Gerry + The Pacemakers, own band), unless the
  first part is not a person ("Hootie & The Blowfish"). Unnamed backing units ("His Orchestra") are dropped.
- A component whose links all come from one billing of a person with their own band is dropped (91 groups). One-off
  duets between independent acts ("Brandy & Monica") stay.
- Credits listing alternate versions ("X Featuring A Or B") link only acts on the same version (the `version` column of `credit_artists_top{N}.csv`, set in the private repo).
- Roles set per credit where they differ: Timbaland is producer/DJ on "Apologize" and a performer elsewhere; Moby
  and Justice are performers.
- Membership of a charity ensemble counts for those who sang on the record (Artists For Puerto Rico); a guest billed
  as "featuring" is not a member (Jonathan Groff / Glee Cast, Mase / The Family).
- Motion: a strong pull toward the final layout, so the picture stays stable; early decades sit as a ring around
  the centre that the 2000s fill later. David likes it as is.

- Labels (2026-12-20, David): anchors are the most charted artists present, taken in turn from each decade their
  chart career centres on (`chartYear`), in larger type with a short name where one exists ("Elvis", "MJ"); they get
  the first pick of places, leader lines if pushed out, and (only the 7 most popular, in gold) a pin at the screen edge when off screen. Smaller artists
  are labelled only when significant now (collaborators in the era, weighted to the last two years) and only where
  they fit. Labels hug the star or head (2026-12-21). "Distinct collaborators" is the one measure shown without its
  technical name (degree). The artist panel has no stats table. Short names live in the data repo (`artists/data/curated/short_names.csv`).

## Notes for the next session

- Dimming: `FrameState.dim` (0..1) grades how far the unlit fade. A hover alone targets 0.5 after a 220 ms pause (leaving lets go at once, then fades), a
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

## 2026-12-20: inputs simplified

- `data/input/overrides.csv` is gone: alternate-version groups arrive as the `version` column of `credit_artists_top{N}.csv`
  and display names (ye -> Kanye West) are already in `aliases.csv`. `load_overrides` removed.
- Source label in `meta.json` / graph.json is now `davidnmora/foundational-billboard-hits-data charts/ (through <date>)`.
  Nothing else in graph.json or layout.json changed (checked with the meta source normalized).
- Rankings has a fifth measure, `eigenvector` (Eigenvector centrality, 0..1 shown as 0-100): power iteration on A + I in `stats.ts`; artists outside the largest cluster score near 0. Whole-range top 5: Lil Wayne, Drake, Kanye West, Nicki Minaj, Jay-Z.
