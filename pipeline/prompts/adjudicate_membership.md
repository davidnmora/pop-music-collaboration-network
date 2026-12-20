# Settle membership disputes

Each line of the input is a possible membership link that only one of two independent passes gave:
`{"member": id, "group": id, "in_wikidata": bool, "pass1": answer or null, "pass2": answer or null, "reason"}`.
`artists.tsv` gives each id's name and years.

Decide, from your knowledge of music history, whether the member **is or was a member** of the group (a person in the
band, one of a duo, a leader billed with their own band, or an act that is part of a larger collective). A collaborator,
featured guest, producer or namesake is not a member.

Write one JSON object per input line to the output file you are given:

```
{"member": "<id>", "group": "<id>", "member_of": true|false, "start": <year or null>, "end": <year or null>, "doubtful": true|false, "reason": "<under 20 words>"}
```

Set `doubtful` when a careful person could reasonably decide either way; those go to David.
