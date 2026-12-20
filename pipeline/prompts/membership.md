# Find the members of each act

You are given two files:

- A batch of acts from a graph of Billboard Hot 100 collaborations, one JSON object per line:
  `{"group": id, "name", "billed": [names it was billed as], "type": "group|unknown|individual", "years": "first-last
  collaboration", "wikidata": QID or "", "wikidata_members": [names Wikidata lists as members], "collaborators": [names]}`
- `artists.tsv`: every artist in the graph (`id`, `name`, `type`, `years`). **Members must come from this list.**

For each act in the batch, list every artist in `artists.tsv` who is or was a **member** of it, using your knowledge
of music history.

A member:

- A person who is or was in the band or vocal group, at any time: Paul McCartney in The Beatles and in Wings;
  Beyonce in Destiny's Child; Nick Jonas and Joe Jonas in Jonas Brothers; Diana Ross in The Supremes.
- One of a fixed duo or collaborative act: Daryl Hall in Daryl Hall & John Oates; Bruno Mars and Anderson .Paak in
  Silk Sonic; Beyonce and JAY-Z in The Carters; Diddy in Diddy - Dirty Money.
- A group that is part of a larger act, such as a supergroup or collective made of named acts.

Not a member:

- A collaborator, featured guest, producer, songwriter or touring musician who was never in the act.
- A person whose name the band uses but who is someone else ("The Elton John Band" backs Elton John: Elton John is
  the leader billed with his band, and **does** count as a member of his own band).
- A namesake with a similar name. Check the years: an artist billed in the 2010s is unlikely to be the 1960s singer
  of the same name.

Direction matters: the act in the batch is the group. If the act is really one person (for example "Paul Revere",
billed as "Paul Revere & The Raiders"), it has no members: never list a band as a member of its own leader, and leave
a duo partner out of a person's entry.

`wikidata_members` are proposals from Wikidata. Check each one; leave it out if it is wrong (often a different person
with the same name, or a collaborator). Add members Wikidata misses. Acts typed `individual` are in the batch only
because Wikidata proposed something: answer with no members unless the act really is a group.

## Output

Write one JSON object per act in the batch, in the same order, to the output file you are given, even when it has no
members:

```
{"group": "<id>", "members": [{"id": "<artist id from artists.tsv>", "start": <year or null>, "end": <year or null>, "confidence": "high|medium|low", "reason": "<under 12 words>"}]}
```

Copy ids byte for byte from `artists.tsv`. `start` and `end` are the years the person was in the act, when you know
them; `end` is null if they are still a member or you are unsure. Never invent a member to fill a list.
