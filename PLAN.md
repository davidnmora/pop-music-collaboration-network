# Plan

Turn Billboard Hot 100 history into a graph of who has collaborated with whom, and make that graph beautiful to watch
grow: a night sky you can wind forward, where artists are stars and collaborations are threads of light.

What is built and what is next is in [PROGRESS.md](PROGRESS.md); how to run and rebuild is in [README.md](README.md).

## Decisions

Signed off by David on 2026-12-20.

1. **Every shared billing is a collaboration, at the finest level.** "Paul McCartney And Wings" links Paul McCartney
   and Wings, with the role "own band".
2. **Group membership is a second kind of link.** It only joins artists already in the graph, is drawn as a dotted
   tether that can be switched off, and never counts as a collaboration.
3. **Fixed duos are one node** (Daryl Hall & John Oates). A member later billed alone is a separate node, linked by membership.
4. **A link dates from the credit's first week anywhere on the Hot 100.**
5. **Only what the Billboard credit says.** Producers and DJs named in a credit (Metro Boomin, DJ Khaled) are kept with
   the role producer/DJ.
6. **One artist under two names is merged** (P. Diddy / Puff Daddy, Senator Bobby / Bill Minkin); each song keeps
   the name it was billed under.
7. **Hand overrides always win**, and a rebuild with the same inputs makes no AI calls and gives identical files.
   (Overrides, including display names and alternate-version groups, now live in the private data repo; this repo receives the result in `data/input/` and reads no overrides file.)
8. **Positions are computed in advance**, never simulated in the browser: yearly keyframes plus a fixed final layout,
   so the same date always looks the same.
9. **The site is published on GitHub Pages.**

## Next: polish and release

- **Detail panel:** click an artist for their collaborators and songs, with dates and peaks.
- **Shareable URL:** era, selected artists and switches kept in the URL.
- **Opening:** the sky starts nearly empty in 1958 and plays forward by itself, then hands over control.
- **Look:** faint shimmer at rest (none when the visitor asks for less motion); expressive serif for the title and year.
- **Phone layout, keyboard and screen-reader support.**
- **About page:** sources (the weekly chart in the data repo's `charts/`, built from public Billboard data), method, and how to send a correction.
- **GitHub Pages:** publish `web/dist`; the README explains a rebuild.

Done when the live site is checked on desktop and phone.

## Moved to the private data repo

Credit splitting, aliases, artist ids and group membership, with their prompts, AI answers and curated tables, are built
in `foundational-billboard-hits-data/artists/`, which writes `data/input/` here (`make network`). This repo keeps graph
building, layout, report and site. Gender (below) is a TODO there, not here.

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
