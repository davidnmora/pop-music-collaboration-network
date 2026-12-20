# Find names that are the same act

The input file is a JSONL list of artist names as billed on Billboard Hot 100 hits, one per line:
`{"name": ..., "years": "first-last year billed", "example": "a song"}`. Some acts appear under more than one name.
Find every set of names that are **the same act**, using your knowledge of music history.

Same act:

- Spelling, case or punctuation variants: "JAY-Z", "Jay Z", "Jay-Z".
- Stage-name changes of one person or one group: "Puff Daddy", "P. Diddy", "Diddy"; "Kanye West", "Ye";
  "Little Stevie Wonder", "Stevie Wonder"; "Snoop Doggy Dogg", "Snoop Dogg"; "Wynter", "Diana Gordon".
- A short billing of the same person: "Janet" and "Janet Jackson"; "Martha" (of Martha & The Vandellas) and "Martha Reeves".
- A character name used by one performer for their own records: "Hannah Montana" and "Miley Cyrus".

Not the same act, keep apart:

- A person and a group they belong to or lead: "Diana Ross" and "The Supremes"; "Diddy" and "Diddy - Dirty Money";
  "Beyonce" and "Destiny's Child"; "Beyonce" and "The Carters".
- Two people with similar names: "Cher" and "Cher Lloyd"; "Eve" and "Eve 6"; "Brandy" and "Brandi Carlile".
- A group and a renamed lineup that is a different band, unless it is plainly a name change of one continuing act
  ("The Jefferson Airplane" and "Jefferson Airplane" are one; "Jefferson Airplane" and "Jefferson Starship" are two).

## Output

Write one JSON object per set of two or more names that are the same act, one per line, to the output file you are given:

```
{"names": ["<name exactly as in the input>", "..."], "preferred": "<the best-known current name, one of names>", "confidence": "high|medium|low", "reason": "<under 15 words>"}
```

Copy names byte for byte. Only list sets; names with no other spelling are left out. Be thorough: go through the
whole list, including near spellings far apart alphabetically ("The Weeknd" / "Weeknd").
