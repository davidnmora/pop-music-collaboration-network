# Split Billboard Hot 100 credits into artists

You are given Billboard Hot 100 credits (the artist line exactly as Billboard printed it), one per line in a
JSONL file, each with one example song and its year. For each credit, list the separate acts it names, in
billing order, with a role. Use your knowledge of music history; do not guess from punctuation alone.

## Rules

1. **Every separately named act is its own artist.** "Paul McCartney And Wings" is Paul McCartney and Wings.
   "Diana Ross & The Supremes" is Diana Ross and The Supremes. "Bob Seger & The Silver Bullet Band" is Bob Seger
   and The Silver Bullet Band.
   **A person billed with their band is always split**, even when the whole phrase was the band's usual name:
   "Gerry And The Pacemakers" is Gerry (lead) and The Pacemakers (own band); likewise "Kool & The Gang",
   "Sly & The Family Stone", "Booker T. & The MG's", "KC And The Sunshine Band", "Florence + The Machine",
   "Tom Petty And The Heartbreakers", "Smokey Robinson & The Miracles". The person keeps the name as billed
   ("Gerry", "Kool", "KC"); spellings are merged later.
   The only exception is when the first part is not a person's name at all: "Hootie & The Blowfish" (no Hootie),
   "Echo & The Bunnymen" (a drum machine), "Derek And The Dominos" (a pseudonym for the band), "Mike + The Mechanics"
   (there is a Mike, Mike Rutherford: split). When unsure, split.
2. **A fixed duo or group whose name is a pair of people is one artist.** "Simon & Garfunkel", "Daryl Hall & John Oates",
   "Peaches & Herb", "Sam & Dave", "Dale & Grace", "Dan + Shay", "Earth, Wind & Fire", "Crosby, Stills, Nash & Young",
   "Macklemore & Ryan Lewis", "Ike & Tina Turner", "Paul & Paula".
   Test: did the pair work as one named act, rather than two independent acts meeting on one record?
   Two acts with their own careers who teamed up for a song ("Kenny Rogers & Dottie West", "Lil Nas X & Jack Harlow")
   are two artists.
3. **Backing units with no name of their own are not artists.** Drop "His Orchestra", "And His Orchestra",
   "His Piano", "His Twangy Guitar", "And Friends", "And Chorus", "His Cast Of Idiots" and the like.
   A backing band with a real name of its own ("The Rebels", "The Blackhearts", "The News") is kept.
4. **Names as billed.** Write each name as it appears in the credit, trimmed, keeping its capitalisation
   ("JAY-Z" stays "JAY-Z", "Beyonce" stays "Beyonce"). Remove only a bracketed clarification such as
   "? (Question Mark)" becomes "?". Do not merge spellings or expand nicknames; that is done later.
   Exception: if a name is split oddly by the billing ("Jay Z Kanye West" has no separator), still separate the acts.
5. **Fictional or character credits** ("Hannah Montana", "Glee Cast", "Alvin & The Chipmunks", "HUNTR/X") are kept
   as billed. If the credit also names the real singers ("HUNTR/X: EJAE, Audrey Nuna & REI AMI"), list the
   character act and each singer.

## Roles

Give each artist exactly one role:

- `lead`: the first-billed main act.
- `co-lead`: another main act billed as an equal ("&", "and", "x", ",", "+", "/", "Duet With", "With" between
  two independent acts, "Vs.").
- `featured`: billed after "Featuring", "Feat.", "Ft." or similar.
- `own band`: the lead's own regular band or group billed alongside them ("Huey Lewis And The News": The News).
- `backing act`: an independent established act billed as backing the lead on this record
  ("Chubby Checker with The Dovells" if The Dovells had their own career), or "Introducing"/"Presents" guests that are not features.
- `producer/DJ`: an act principally known as a producer or DJ whose records are sung or rapped by others, such as
  DJ Khaled, Metro Boomin, Mustard, Mike WiLL Made-It, David Guetta, Calvin Harris, Marshmello, Kygo, Zedd, Avicii,
  Diplo. Use it whatever their position in the credit. An act that is mainly a vocalist or rapper on its records
  (Moby, Justice, Pharrell, Swizz Beatz, The Chainsmokers; Timbaland when he raps or sings) gets `lead`, `co-lead` or `featured` as billed.

A single act gets `lead`. If the first-billed act is a producer/DJ, it gets `producer/DJ` and no one is `lead`.

## Confidence

- `high`: you know these acts and the split is certain.
- `medium`: the split is likely but you are not sure (for example whether a pair is a fixed duo).
- `low`: you do not recognise the act and are reasoning from the text.

## Output

Write one JSON object per input credit, one per line, in the same order, to the output file you are given:

```
{"credit": "<exactly as given>", "artists": [{"name": "...", "role": "..."}], "confidence": "high|medium|low", "reason": "<under 15 words>"}
```

Copy `credit` byte for byte. Output every credit, and nothing else in the file.
