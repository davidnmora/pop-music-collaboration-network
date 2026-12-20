# Plan

Turn Billboard Hot 100 history into a graph of who has collaborated with whom, then make that graph
beautiful to watch grow.

- **Pipeline:** one command rebuilds the graph from chart data for any Top N. Starts with Top 20.
- **Visualization:** a static site with an era selector, play, artist search and gender filter.

**Priorities (David, 2026-12-20):** a correctly parsed graph matters most. Get to a working prototype quickly.
Membership and gender are nice to have and come last.

## Decisions

Signed off by David on 2026-12-20.

1. **Every shared billing is a collaboration, at the finest level.** "Paul McCartney And Wings" is a link
   between Paul McCartney and Wings, with the role "own band". Combining acts can come later.
2. **Group membership is a second kind of link.** Paul McCartney is linked to The Beatles and to Wings as a
   member, with years where known. A membership link only joins two artists already in the graph; it never
   adds one. It is drawn differently from a collaboration, can be switched off, and does not count toward
   an artist's number of collaborators.
3. **Fixed duos are one node.** Daryl Hall & John Oates is one act. If a member is later billed alone, that
   member is a separate node, linked to the duo by membership.
4. **Gender has four values: female, male, non-binary/other, mixed group**, plus `unknown`. Groups are drawn
   differently from individuals.
5. **An link dates from the credit's first week anywhere on the Hot 100**, as a stand-in for when the song
   reached public awareness. The first Top N week is stored too.
6. **Only what the Billboard credit says.** Unbilled vocals, writers and producers are left out. When a
   credit names a producer or DJ, such as Metro Boomin or DJ Khaled, they are included with that role, so
   they can be told apart from performers.
7. **The site is published on GitHub Pages** in the last stage.

## What exists already

These are sibling folders of this repo and are read-only here. Stage 1 copies what is needed into
`data/seed/`, so the pipeline never depends on them afterwards. The one shared piece is chart data: the project reads a
pinned tag of the public `davidnmora/hot100` repo (`HOT100_VERSION`), never a sibling folder, so it still builds
without any neighbour present.

| Source | Use |
|---|---|
| `../pop-lyrics/src/pop_lyrics/catalog.py`, `canonical.py`, `chart_supplement.py` | Logic for downloading charts and merging spellings of one song (superseded by the shared `hot100` repo) |
| `../billboard-lyric-exploration/data/22.5-OUTPUT-2-corrected-name-splits-with_type_and_gender-SEP-2023-UPDATE.csv` | Credit to artist list, with hand fixes |
| `../billboard-lyric-exploration/data/22.5-OUTPUT-1-gender-lookup-table-SEP-2023-UPDATE.csv` | Artist to type (individual or group) and gender |
| `../love-song-labels/inputs/performer_lists_new.csv` | 63 newer credits, split by hand |
| Google Sheet read by exploration notebook 22.4 | Artist names to merge: Jay-Z, Beyonce, Nas and 9 more. Still live |
| Google Sheet read by exploration notebook 22.5, two tabs | Hand fixes for unknown genders and for wrongly split duos and bands |

A quick prototype on 2026-12-20 joined these to the current Top 20 catalog (8,586 songs, 3,747 distinct credits):

| Measure | Value |
|---|---|
| Artists with a collaborator | 830 |
| Links (distinct pairs of artists) | 1,024, from 881 songs |
| Connected components | 175: one of 420 artists, 140 of just two |
| Most collaborators | Drake 37, Lil Wayne 33, Justin Bieber 23, Nicki Minaj 22 |
| Links that first appear before 1990 / from 2000 on | 149 / 765 |

**These counts are low.** The old tables were built for Top 10 songs. 1,146 of the 3,747 credits have never
been split, and about 460 of those contain a word or sign that suggests a collaboration. The finished
graph is likely to be around 1,100 to 1,400 artists.

Known faults in the old data, to fix rather than inherit:

- Names were merged by substring, which can alter longer names that end the same way. Match whole names.
- 12 artists have two conflicting gender rows, including Halsey, Jaden Smith, Dawn, and Earth, Wind & Fire.
- 24 recent artists have no gender row, such as Chappell Roan and Tate McRae.
- Some artist pairs are still joined as one artist ("Skrillex & Diplo"), and some acts are still split
  ("Daryl Hall" and "John Oates").

## Part 1: the pipeline

```
make graph TOP_N=20

 charts ──> catalog ──> credits ──> artists ──> graph ──> layout ──> web data ──> later: membership, gender
                           │            │                                                       │         │
                           └── review queue: unresolved items, filled by AI, checked, then committed
```

Python for data steps and Node for layout. Raw downloads and intermediate files are not committed.

### Steps

1. **Charts.** Download `hot100.csv` from the pinned tag of `davidnmora/hot100` (currently `v2026.12.19`). That repo
   repairs the upstream sources and gives each song one `song_id`; ties are kept as billboard.com prints them.
2. **Catalog.** One row per song and credit with peak at or above N: debut date, first Top N date, peak,
   weeks on chart, weeks in Top N. Dates are recomputed from chart weeks.
3. **Credits.** Split each credit into ordered artists with a role: lead, co-lead, featured, own band,
   backing act, or producer/DJ.
   Lookup order: hand overrides, seed tables, then committed AI results. Plain solo names pass through by rule.
4. **Artists.** Map every spelling to one artist id, using the merge sheet plus new aliases. Report names
   that differ only by case, punctuation, "The", or one or two letters. "P. Diddy" and "Puff Daddy" are one person.
5. **Graph.** Make a link for every two artists on a credit, then drop artists with no link.
6. **Layout.** Compute positions through time (see below).
7. **Web data.** Write the files the site loads, plus a build report comparing counts with the last build.
8. **Membership** (added in stage 3). For the artists that remain, look up which groups they belong to, with years, in Wikidata
   (`member of` and `has part`). AI fills gaps under the same review rules. Keep only links where both nodes are in the graph.
9. **Gender** (added in stage 5). Label only the artists that remain. Use seed data first, then Wikidata, then AI for the rest.
   Record the source of each label. Until then every node is `unknown` and the gender filter is hidden.

### AI steps

Used for splitting credits and giving roles, proposing aliases, and gaps in membership and gender. Each follows the same rules:

- The pipeline writes unresolved items to a queue file and **stops with a clear message**. It never guesses.
- An agent fills the queue from a prompt kept in `pipeline/prompts/`. It can be a Claude Code subagent, so no API key is needed.
- Each answer carries a confidence and a short reason. A second, independent pass labels the same items, and
  disagreements or low confidence go to a short list for David.
- Accepted answers go into a committed CSV. A rebuild with the same inputs makes no AI calls and gives the same graph.

### Gender labels

These describe real people, so the bar is public self-identification. Any label of non-binary/other, and any change from the
seed data, needs a source link. If nothing reliable is found, the value is `unknown`, never a guess from a name or a photo.
The site says that labels reflect what is publicly known as of the build date, and how to send a correction.

### Committed data

| File | Contents |
|---|---|
| `data/seed/*.csv` | Snapshots of the older tables and sheets |
| `data/curated/credits.csv` | credit, artist, position, role, source |
| `data/curated/aliases.csv` | name as billed, artist id |
| `data/curated/membership.csv` | member, group, start year, end year, source, source link |
| `data/curated/artists.csv` | artist id, display name, type, gender, source, source link |
| `data/curated/overrides.csv` | Hand corrections; these always win |
| `web/public/data/graph.json` | Nodes, links and songs |
| `web/public/data/layout.bin` | Positions through time |

Sheet addresses are not committed, because this repo is public. They are read from `.env`; without them the
committed snapshots are used.

### Graph format

- **Node:** id, name, type, gender, first and last collaboration date, number of collaborators, number of collaborative songs.
- **Collaboration link:** the two artists and a list of songs.
- **Membership link:** member, group, start and end year if known.
- **Song:** title, full credit as billed, debut date, first Top N date, peak, weeks on chart, weeks in Top N, and each artist's role.

Two billings of one song, such as an original and its remix with a guest, are kept as separate credits, each with its own date.

## Part 2: the visualization

### Renderer

**Canvas 2D with a few d3 modules** (`d3-zoom` for pan and zoom, `d3-quadtree` for hover, `d3-scale`,
`d3-ease`). With about 1,200 nodes, a WebGL engine such as cosmos is more than we need. Because positions are computed in
advance, drawing a frame is just: for each visible link, draw a curve; for each visible node, draw a dot and its glow. Glow, labels and
custom marks are easier on a plain canvas than in cosmos, which has no labels and no custom shaders.

**No live simulation in the browser.** A live simulation can lurch when nodes arrive and gives a different picture on each
visit. Positions computed in advance are the same every time and can be tested for jumps. This is also how this differs from
[d3-dynamic-graph](https://github.com/davidnmora/d3-dynamic-graph), which runs a live force simulation in SVG. Its handling of nodes
entering and leaving is worth borrowing.

The drawing code sits behind a small interface (`draw(frameState)`), so a WebGL renderer such as `@cosmos.gl/graph` (MIT) can replace
it later without touching the rest. That is worth doing only if the graph grows to tens of thousands of nodes, for example at Top 100.

The site is Svelte 5, TypeScript and Vite, built to static files.

### Smooth motion through time

1. Lay out the complete graph once. This is where everything ends up.
2. Step from 1958 to today, one keyframe per year. Each keyframe starts from the previous one and is pulled
   gently toward the final layout, with a penalty on movement.
3. A new artist appears beside an existing collaborator. A new link with no link to the rest appears in open space near its final place.
4. Small separate groups sit around the main cluster like outlying islands, so they don't drift off.
5. The site interpolates between keyframes along a smooth curve.
6. The single final layout stays available as a switch: every artist already in its final place, appearing there.
7. Membership links pull gently, so members sit near their groups; they never count as collaborations.

**Positions depend only on the end of the selected era.** Moving the start changes what is visible but moves nothing, and the
same date always looks the same.

Targets, checked by a script: in a typical year the median artist moves less than 1% of the layout's width, and 99% move less than 5%.
When two large clusters join, they glide together over several years.

### Interaction

- **Era selector.** A timeline along the bottom with two handles over a histogram of new collaborations per year. Drag either handle, or
  drag the middle to move the whole window. Arrow keys work too. An artist or link shows if it has a collaboration dated inside the era.
- **Play.** Two modes: *Grow* keeps the start fixed while the end advances; *Drift* slides a fixed-width window. Default speed is about
  one year per second, with slower and faster options. New collaborations flare briefly and their song titles pass by. Touching the timeline pauses.
- **Search.** Type to find artists and select several, shown as removable chips. They and their collaborators stay bright while the rest dims.
  With two or more selected, show the collaborations between them.
- **Gender filter.** Toggle each value. Artists that don't match dim rather than vanish, so the shape holds. An link stays lit when both of its artists match.
- **Hover and click.** Hover a node for its name and links. Click for a panel listing collaborators and songs with dates and peaks. Hover a link for its songs.
- **Membership.** A switch shows or hides group-membership links.
- **View.** Pan, zoom, reset. Selections and era are kept in the URL, so a view can be shared.

Filters combine: the era decides what is present, and search and gender decide what is lit.

### Look

A night sky you can wind forward. Nodes (artists) are stars and links (collaborations) are fine threads of light.

- **Ground:** deep blue-black with slight depth and grain, not flat black.
- **Nodes:** stars with a bright core and a soft glow, sized by collaborators within the era. Groups are drawn as a ring, individuals as a solid point.
- **Colour:** gender, in four luminous hues that avoid pink and blue stereotypes and are tested for colour blindness. Working palette:
  amber, sea green, violet and pearl.
- **Links:** threads of light, thin and slightly curved, blending their two artists' colours, brighter with more shared songs.
  Membership links are fainter, dotted tethers.
- **Motion:** nodes bloom as they arrive and links draw themselves between nodes. At rest there is a faint shimmer. All of this is reduced
  when the visitor asks for less motion.
- **Type:** an expressive serif for the title and the large year display, and a quiet sans serif for controls. Artist names show for the most
  connected artists and appear for others as you zoom in, without overlapping.
- **Opening:** the sky starts nearly empty in 1958 and plays forward by itself, then hands over control.

## Stages

Each stage fits in one fresh session and ends with a commit, a push and an update to [PROGRESS.md](PROGRESS.md).

| Stage | Work | Done when |
|---|---|---|
| **1. Correct graph** | Repo scaffold, chart downloads, seed snapshots, catalog for any N, credit splits and roles, aliases, links, dropping unconnected artists, AI queue and its review, build report | Every credit resolves; every multi-artist credit is checked by two independent passes; the 100 most connected artists are checked by hand; a rebuild gives identical files with no AI calls; short list of doubtful credits sent to David |
| **2. Working prototype** | One static layout of the whole graph, canvas renderer with pan, zoom and hover, era selector, play, search | David can open it locally, pick an era, press play and find artists. Nodes may still jump during play |
| **3. Membership** | Membership links from Wikidata and AI review, drawn as dotted links with an on/off switch; a gentle pull in the static layout so members sit near their groups | The 50 most connected groups are checked by hand |
| **4. Smooth motion** | Yearly keyframe layouts (membership links as a gentle pull), movement check, interpolation, nodes and links that bloom in; the fixed layout kept as a switch | Movement targets met; David likes the motion |
| **5. Gender** | Gender labels with sources, colour by gender, gender filter | Every node has a gender or `unknown`, with a source where required |
| **6. Polish and release** | Look as described above, labels, detail panel, shareable URL, opening sequence, phone layout, keyboard and screen reader support, about page, GitHub Pages | Live site checked on desktop and phone; README explains a rebuild |

Stages run in order. David's review is needed after 1 (doubtful credits), 2 (prototype) and 4 (motion).

To start one: *"Read PROGRESS.md and PLAN.md, then do stage N."*

## Risks

| Risk | Response |
|---|---|
| Wrong splits or merges create false links | Two independent passes, hand check of the most connected artists, and overrides that always win |
| A wrong gender label about a real person | Source required where it matters, `unknown` allowed, correction route on the site |
| The 2000s and later crowd out earlier decades | Yearly layouts give early decades their own room; *Drift* shows any era by itself |
| A chart source goes stale or changes format | One pinned, shared chart repo, and the build stops if weeks are missing or counts fall |
| Chart data has no stated licence | Commit only derived facts, credit the sources, and don't republish the weekly files |

## Out of scope for now

Lyrics, audio, genres, unbilled songwriters and producers, and charts other than the Hot 100.
