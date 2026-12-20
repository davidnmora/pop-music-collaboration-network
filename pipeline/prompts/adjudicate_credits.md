# Settle disputed credit splits

Two independent passes split Billboard Hot 100 credits into artists with roles, following
`pipeline/prompts/split_credits.md` (read it first: its rules and roles apply here unchanged). For the credits in
your input file they disagreed, one of them was not confident, or the older seed table (GPT-4 in 2023, with some
hand fixes; it has no roles and may spell names differently) named a different set of artists.

Each input line has: `credit`, `example` (a song and year), `seed` (list of names, or null), `pass1`, `pass2`.

For each credit, decide the correct answer yourself. Do not just pick the majority: the seed is often wrong about
"His Orchestra" style units and fixed duos, and either pass can be wrong. Differences only in name spelling between
the seed and the passes do not matter; names stay as billed in the credit.

Mark `doubtful: true` only when a person who knows the music would still need to check, for example you cannot
tell whether a pair is a fixed duo, or the role is a real judgment call that changes the graph. Keep that list short:
a pure role disagreement between `co-lead` and `featured` is not doubtful unless it matters.

## Output

One JSON object per input line, same order, to the output file you are given:

```
{"credit": "<exactly as given>", "artists": [{"name": "...", "role": "..."}], "confidence": "high|medium|low", "doubtful": false, "reason": "<under 20 words; if doubtful, phrase it as the question to ask>"}
```
