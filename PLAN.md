# Plan

Turn Billboard Hot 100 history into a graph of who has collaborated with whom, and make that graph beautiful to watch
grow: a night sky you can wind forward, where artists are stars and collaborations are threads of light.

How to run, rebuild and find your way around the code is in [README.md](README.md).

## Decisions

Signed off by David on 2026-12-20.

1. **Every shared billing is a collaboration, at the finest level.** "Paul McCartney And Wings" links Paul McCartney
   and Wings, with the role "own band".
2. **Group membership is a second kind of tie, kept apart from links.** It only joins artists already in the graph,
   is drawn as a dotted tether, and never counts as a collaboration. It pulls harder in the layout than any collaboration, so members sit
   beside their groups (2026-12-21, David); the tether is always drawn.
3. **Fixed duos are one node** (Daryl Hall & John Oates). A member later billed alone is a separate node, linked by membership.
4. **A link dates from the credit's first week anywhere on the Hot 100.**
5. **Only what the Billboard credit says.** Producers and DJs named in a credit (Metro Boomin, DJ Khaled) are kept with
   the role producer/DJ.
6. **One artist under two names is merged** (P. Diddy / Puff Daddy, Senator Bobby / Bill Minkin); each song keeps
   the name it was billed under.
7. **Hand overrides always win**, and a rebuild with the same inputs makes no AI calls and gives identical files.
   (Overrides, including display names and alternate-version groups, now live in the private data repo; this repo takes the result into `data/input/` and reads no overrides file.)
8. **Positions are computed in advance**, never simulated in the browser: yearly keyframes plus a fixed final layout,
   so the same date always looks the same.
9. **The site is published on GitHub Pages.**

## Rules settled later

These refine the decisions above and are already applied in the data and the site.

- A person billed with their band is split ("Gerry And The Pacemakers" is Gerry + The Pacemakers, own band), unless the
  first part is not a person ("Hootie & The Blowfish"), or is a mascot or pseudonym fronting a studio act ("Jive Bunny
  & The Mastermixers", "Billy Joe & The Checkmates"). Unnamed backing units ("His Orchestra") are dropped. A group of
  its own that backed a singer is a backing act, and the singer is not its member ("Billy J. Kramer With The Dakotas",
  "Roy Orbison And The Candy Men"); nor is a duo a member of its backing band (Jon & Robin, The In Crowd).
- A component whose links all come from one billing of a person with their own band is dropped (85 groups). One-off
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

## Vocabulary (2026-12-21, David)

Code, data and dev notes use graph terms; everything a visitor reads uses music terms. Never mix them in one place.

| Concept | Code / data / dev notes | Site, stories, About |
|---|---|---|
| The whole structure, and the picture of it | graph | collaboration network (then "network") |
| A vertex | node | artist (groups and duos are artists too) |
| A collaboration tie | link | collaboration |
| A neighbour | neighbour | collaborator |
| Number of neighbours | degree | distinct collaborators |
| Group and member | membership (never "link") | member of / members |
| Connected component | component | cluster, with "(connected component)" on first use |
| Shortest path | path | chain |

Not "map", "connections", "pairs" or "entity" on the site. Graph-statistics names appear only in parentheses after
the plain label (`METRICS[].term`).

## Next: optional polish

Released on GitHub Pages (https://davidnmora.github.io/pop-music-collaboration-network/) with labels for anchor artists, a
detail panel, shareable URLs, an opening sequence, an About dialog and a phone layout. Left, all optional:

- **Shimmer:** a faint twinkle at rest (none when the visitor asks for less motion).
- **Screen readers:** the canvas is invisible to them; a text list of the visible artists and links would fix that.
- **Phone polish:** pinch zoom and tap targets are untested on a real device.

## Moved to the private data repo

Credit splitting, aliases, artist ids and group membership, with their prompts, AI answers and curated tables, are built
in `foundational-billboard-hits-data/artists/`, from which this repo takes `data/input/` (`make receive`); the data repo
knows nothing about this one. This repo keeps graph building, layout, report and site. Gender (below) is a TODO
there, not here.

## TODO: gender (low priority, in the private data repo)

Not planned for now. Every node is `unknown` and there is no gender filter. The data work (seed table, Wikidata, AI under
two-pass review) belongs under `artists/` in the private repo; this repo would only receive the column and add the site
colour and filter. If it is picked up later:


- Values: female, male, non-binary/other, mixed group, or `unknown`.
- Labels describe real people, so the bar is public self-identification. Use the seed table
  (`data/seed/gender_2023.csv`) first, then Wikidata, then AI under the usual two-pass review. Any non-binary/other
  label, and any change from the seed data, needs a source link. If nothing reliable is found, keep `unknown`.
- Known seed faults: 12 artists with conflicting rows (Halsey, Jaden Smith, Dawn, Earth, Wind & Fire), 24 recent
  artists with none (Chappell Roan, Tate McRae).
- Site: colour by gender in four hues that avoid pink and blue and pass colour-blindness checks; a filter that dims
  rather than hides; a note that labels reflect what is publicly known at build time.

## Out of scope

Lyrics, audio, genres, unbilled writers and producers, charts other than the Hot 100, and a WebGL renderer (only
worth it if the graph grows to tens of thousands of nodes, for example at Top 100).
