# Progress

The source of truth for what is done and what is next. To continue in a fresh session, read this
file, then the matching stage in [PLAN.md](PLAN.md). Update this file and commit at the end of each stage.

**Now:** stage 1 done and David's review applied. Next: stage 2.

| Stage | State | Result |
|---|---|---|
| 0. Plan and repo | done | PLAN.md signed off 2026-12-20 |
| 1. Correct graph | done 2026-12-20 | Top 20: 1,096 artists, 1,645 links, 1,311 collaborative songs. See `data/build/report.md` |
| 2. Working prototype | not started | |
| 3. Smooth motion | not started | |
| 4. Membership | not started | |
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
  acts ("Brandy & Monica") stay. Dropping every single-credit group would remove 448 artists; David to confirm the narrower rule.
- Same artist under two names is always merged (Disco Tex / Sir Monti Rock III, David Seville / The Chipmunks,
  Dr. Hook And The Medicine Show / Dr. Hook). One id per artist; each song keeps the name it was billed under
  (`billed`), and each node lists all its billed names (`billedNames`), so the site can show them in context.
- Split a leader from their band only where it connects to something; the island rule above does this.
- Moby and Justice are performers (lead). Timbaland's role is set per credit: producer/DJ on "Apologize"
  (Timbaland Featuring OneRepublic), performer where he raps or sings.
- The chart-data faults also affect pop-lyrics and love-song-labels: see `../pop-lyrics/CHART_DATA_PLAN.md`.

## Notes for the next session

- Stage 2 reads `web/public/data/graph.json`: `nodes` (id, name, billedNames, type, gender, firstCollab, lastCollab, collaborators,
  collabSongs), `links` (source, target, songs), `membership` (empty until stage 4), `songs` (id, title, credit, debut,
  firstTopN, peak, weeks, weeksTopN, artists with id, role and the name billed on that song). Type comes from the seed table where known; gender is `unknown`.
- If a later chart download adds new names, the alias step checks them only by rule unless the alias passes are rerun
  (`data/work/queue/aliases.jsonl` holds the full list).
- Python is the system 3.9 in `.venv`; no Node code yet.
