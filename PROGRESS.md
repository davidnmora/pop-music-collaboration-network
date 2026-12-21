# Progress

The source of truth for what is done and what is next. To continue in a fresh session, read this
file, then the matching stage in [PLAN.md](PLAN.md). Update this file and commit at the end of each stage.

**Now:** stage 4 done; no open questions for David. Next: stage 5 (gender).

| Stage | State | Result |
|---|---|---|
| 0. Plan and repo | done | PLAN.md signed off 2026-12-20 |
| 1. Correct graph | done 2026-12-20 | Top 20: 1,094 artists, 1,644 links, 1,310 collaborative songs. See `data/build/report.md` |
| 2. Working prototype | done 2026-12-20 | `make dev`: static layout, canvas renderer, era selector, play, search |
| 3. Membership | done 2026-12-20 | 151 membership links (95 also in Wikidata); dotted tethers with a Members switch; gentle pull in the layout |
| 4. Smooth motion | done 2026-12-20 | 70 yearly keyframes; every year within the movement targets; Moving / Fixed switch; bloom-in |
| 5. Gender | not started | |
| 6. Polish and release | not started | |

## Decisions made

- 2026-12-20: Top 20 is the first dataset; N is a parameter.
- 2026-12-20: artists with no collaborator are dropped before any labelling.
- 2026-12-20: the seven decisions under "Decisions" in PLAN.md (finest resolution, membership links, duos, gender values,
  debut date, billed credits only with producer/DJ role, GitHub Pages).
- 2026-12-20: correct parsing first, then a quick working prototype; membership and gender moved to the end.
- 2026-12-20: Canvas 2D plus d3 modules for drawing, with positions computed in advance; cosmos only if the graph grows a lot.
- 2026-12-20 (stage 1, applying decision 1): a person billed with their band is always split ("Gerry And The Pacemakers"
  is Gerry + The Pacemakers, own band), unless the first part is not a person ("Hootie & The Blowfish"). Unnamed
  backing units ("His Orchestra") are dropped. A person and their namesake band ("Elton John" / "The Elton John Band")
  are separate nodes.
- 2026-12-20: credits listing alternate versions ("X Featuring A Or B") link only acts on the same version, via
  `groups` overrides; the graph step stops on any new " Or " credit without one.
- 2026-12-20: a chart week is taken from the main source when it holds positions 1–100 exactly once, otherwise from
  whichever source covers more positions (53 weeks from the second source, 11 of them after the main source ends).
  Superseded by the next line.
- 2026-12-20: chart data from the shared `davidnmora/hot100` repo, pinned at `v2026.12.19`; songs keyed by its `song_id`
  (replaces `song_key`). Ties are kept as published. The old two-source download and repair are gone.

- 2026-12-20: David approved the stage 2 prototype. Stage 4 (smooth motion) must keep the single precomputed layout (every artist
  in its final place from the start) as an option alongside the yearly keyframes, e.g. a "Fixed / Moving" switch.
- 2026-12-20: islands are dropped only when they come from one billing of a person with their own band (181 artists);
  other one-credit islands such as one-off duets (126 islands, 267 artists) stay.

- 2026-12-20: membership moved before smooth motion (now stage 3; motion is stage 4), so layouts can use membership
  links as a gentle pull and stage 4 is built once. Prompted by Nick Jonas, Joe Jonas and Jonas Brothers being three
  unlinked nodes. One-billing islands stay for now; pruning them is a possible later step.

## Stage 1 results

- Pipeline: `make graph TOP_N=20` (charts → catalog → credits → artists → graph.json → report). Rebuild is byte-identical
  and makes no AI calls (`make check-rebuild`).
- Every credit resolves: 2,393 plain solo names by rule; 1,351 others split by two independent agent passes
  (1,163 agreed, 720 of them also matching the seed table), 185 disputes settled by an adjudicating pass, 5 by hand override.
- Aliases: 3,371 billed names → 3,288 artists. Two independent passes over the full name list, 23 one-sided pairs
  settled by hand.
- The 100 most connected artists were checked against their collaborator lists. Fixes: "Or" credits, two roles,
  display name "Kanye West" (passes preferred "Ye").
- Graph before David's review: 268 components, largest 631; 209 two-artist components. After it: see the table above.

## David's review of stage 1 (2026-12-20)

- Groups whose links all come from one billing of a person with their own band ("Gerry And The Pacemakers") are
  dropped from the graph: 90 groups, 181 artists (`data/work/dropped_islands.csv`). One-off duets between independent
  acts ("Brandy & Monica") stay. Dropping every single-credit group would remove 448 artists; David confirmed the narrower rule on 2026-12-20.
- Same artist under two names is always merged (Disco Tex / Sir Monti Rock III, David Seville / The Chipmunks,
  Dr. Hook And The Medicine Show / Dr. Hook). One id per artist; each song keeps the name it was billed under
  (`billed`), and each node lists all its billed names (`billedNames`), so the site can show them in context.
- Split a leader from their band only where it connects to something; the island rule above does this.
- Moby and Justice are performers (lead). Timbaland's role is set per credit: producer/DJ on "Apologize"
  (Timbaland Featuring OneRepublic), performer where he raps or sings.
- The chart-data faults also affect pop-lyrics and love-song-labels: see `../pop-lyrics/CHART_DATA_PLAN.md`.

## Stage 2 results

- `web/scripts/layout.mjs` (run by `make layout`, part of `make graph`): one d3-force layout of the whole graph,
  deterministic, written to `web/public/data/layout.json` (`{ width, height, positions: { id: [x, y] } }`). Small
  components get a stronger pull to the centre, so they sit as islands around the main cluster.
- Site: Svelte 5 + TypeScript + Vite in `web/`. `src/lib/data.ts` loads both files and turns dates into fractional
  years; `src/lib/era.ts` works out what is present in an era `[start, end)` (a link shows if any of its songs debuts
  inside it); `src/lib/renderer.ts` draws one `FrameState` on a canvas (threads, glowing stars, rings for groups,
  non-overlapping labels); `Timeline.svelte` is the two-handle era selector over a histogram of new collaborations per
  year (drag handles or the middle, click to move the nearer handle, arrow keys, shift for 5 years);
  `Search.svelte` gives chips; `App.svelte` holds state, d3-zoom, quadtree hover, play.
- Play: space or the button. Grow advances the end, Drift slides the window; 0.5×–4×. New links and arrivals flare
  during play only; song titles pass by top right. Touching the timeline pauses.
- Selecting artists (search or click) lights them and their in-era collaborators; with two or more, the links
  between them are drawn gold and listed in a panel. Hover a star for its collaborators, a thread for its songs.

## Stage 3 results

- `pipeline/membership.py`, run by hand (`make membership-wikidata`, then `make review-membership`); `make graph` only
  reads the committed tables and stops if the graph gains an artist missing from `membership_scope.csv`.
- Wikidata: 1,026 of 1,096 artists matched (873 by exact English label or alias, the rest by search, music acts only),
  `data/curated/wikidata_ids.csv`. 100 `member of` / `has part` / `part of` claims between graph artists
  (`membership_wikidata.csv`). The API refuses generic user agents; the script sends a descriptive one with no personal details.
- Agents: 464 acts not known to be a single person, two independent Sonnet passes (`pipeline/prompts/membership.md`),
  138 links agreed, 34 disputes settled by an Opus adjudicator (17 kept). 5 Wikidata claims rejected by both passes
  (Mick Jagger / The All Stars, Prince / The Family, Tyler, The Creator / ¥$: wrong-entity matches or not members).
- Hand check of the 50 most connected groups: four links dropped by `member` overrides (both passes had The Raiders
  and Mark Lindsay inside the person Paul Revere, Cult Jam inside Lisa Lisa, Dee Dee Ford inside Don Gardner). The
  prompt now says the act in the batch is always the group. Most groups with no members are correct: their members are
  never billed separately (Imagine Dragons, 112, OutKast).
- Graph: `membership` holds `{member, group, start?, end?}`. Membership joins 17 collaboration components (178 → 161).
- Layout: membership is a link force of strength 0.08, or 0.5 when it joins two separate collaboration components, so
  islands sit by their group (Nick Jonas, Joe Jonas beside Jonas Brothers). Inside the main cluster collaborations win,
  so some tethers stay long (Young Money, G-Unit).
- Site: faint dotted sea-green tethers when both artists are in the era; a Members switch; selecting or hovering an
  artist lights their groups or members; the tooltip lists them.
- Doubtful, for David: the seven Artists For Puerto Rico singers (kept as members of the charity ensemble), Jonathan
  Groff in Glee Cast and Mase in The Family (kept), Project Pat in Three 6 Mafia and Bill Minkin in Senator Bobby (not kept).
- 2026-12-20, David: Kandi Girl is Kandi Burruss, so she is a member of Xscape (`member` override, 1991–).

## Stage 4 results

- `web/scripts/layout.mjs` now writes the fixed layout (unchanged, `layout.json` `positions`) and 70 keyframes, one per
  year boundary 1958–2027, to `web/public/data/layout.bin` (Int16 x, y × 10, keyframe-major, node order and years in
  `layout.json` `keyframes`). Keyframe k holds every artist with a collaboration before `years[k]`; slots before an
  artist's first keyframe repeat its first position.
- Each keyframe starts from the previous one, with the same forces as the fixed layout (collaborations, membership pull,
  charge, collide, centre pull), plus a pull toward the fixed position (`TO_FINAL` 0.2) and a penalty on moving from last
  year (`STAY` 0.25). A soft cap (tanh, 3% of the width) limits any one artist's move per year; the rest carries over,
  so joined clusters glide together over several years. A newcomer appears 14 units from a collaborator already placed,
  on the side of its final position; a new island appears at its final place.
- The centre pull matters: without it islands came to rest about 12% of the width further out than in the fixed layout.
  With it the last keyframe is within 0.8% (median), 5.5% (p99) of the fixed layout.
- `make check-motion` (also run by `make layout`): typical year median move 0.20% of width (target < 1%), p99 1.2%
  (target < 5%); every year meets both; worst year p99 2.9%.
- Site: `positionsAt` interpolates the keyframes on a Catmull-Rom curve at the era's end, every frame; link curves and the
  hover quadtree use current positions. A Moving / Fixed switch glides between the two over 0.9 s. During play, stars
  bloom in over 0.3 years of era time and new threads draw themselves out from the artist already present. A sliding
  Drift window no longer re-flares artists that stay in view (`arrival` in `era.ts`).
- Trade-off for David: the strong pull toward the final layout keeps the picture stable, but early decades sit as a ring
  around an empty centre that the 2000s hip-hop cluster fills later. A weaker `TO_FINAL` (e.g. 0.05) lets early acts
  use the centre, at the cost of more drift later and a last keyframe further from the fixed layout (median 3%).

- 2026-12-20, David: likes the motion as built (strong pull to the final layout, early decades as a ring).
- 2026-12-20: the 11 doubtful membership links were settled by web research (subagent), at David's request, as
  `member` overrides. Kept: the seven Artists For Puerto Rico singers (they sang on the record). Dropped: Jonathan Groff /
  Glee Cast (recurring guest, billed as featured), Mase / The Family (guest on No Way Out), Project Pat / Three 6 Mafia
  (affiliate). Senator Bobby is Bill Minkin's own RFK impression, so the two are merged by an `alias` override (same
  artist under two names); their only link was with each other, so the graph loses that pair (1,094 artists). An
  override now removes a link from `doubtful_membership.csv`.

## Notes for the next session

- Stage 2 reads `web/public/data/graph.json`: `nodes` (id, name, billedNames, type, gender, firstCollab, lastCollab, collaborators,
  collabSongs), `links` (source, target, songs), `membership` (member, group, start, end), `songs` (id, title, credit, debut,
  firstTopN, peak, weeks, weeksTopN, artists with id, role and the name billed on that song). Type comes from the seed table where known; gender is `unknown`.
- If a later chart download adds new names, the alias step checks them only by rule unless the alias passes are rerun
  (`data/work/queue/aliases.jsonl` holds the full list).
- Python is the system 3.9 in `.venv`. Node 20 in `web/` (TypeScript pinned to 5 for svelte-check).
- Node positions are mutable: `App.svelte` sets `node.x/y` each frame (`placeNodes`). Anything cached from positions
  must be rebuilt per frame or computed on the fly (`controlPoint`, the quadtree in `pick`).
- Layout knobs can be tried without editing: `TO_FINAL=0.05 STAY=0.25 CAP=0.03 make layout`.
- Hold `GNode` objects in `$state.raw`, not `$state`: deep proxies break `Set`/`Map` lookups by node.
