<script lang="ts">
  import type { GLink, GNode, Song } from './data';

  interface Props {
    nodes: GNode[];
    songs: Song[];
    selected: GNode[];
    /** Selected collaborations: picking a song adds the threads it makes. */
    links: GLink[];
    /** Artist ids with a face cut-out, shown beside their name. */
    faces: Set<string> | null;
  }

  let { nodes, songs, selected = $bindable(), links = $bindable(), faces }: Props = $props();
  const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  const years = (n: GNode) => {
    const a = n.firstCollab.slice(0, 4);
    const b = n.lastCollab.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  };

  let query = $state('');
  let active = $state(0);
  let open = $state(false);

  // Each song with the threads it makes (songs that link no two artists in the graph are left out).
  const songLinks = $derived.by(() => {
    const m = new Map<Song, GLink[]>();
    for (const n of nodes)
      for (const l of n.links)
        if (l.source === n)
          for (const s of l.songs) {
            const ls = m.get(s);
            if (ls) ls.push(l);
            else m.set(s, [l]);
          }
    return m;
  });
  const songTitles = $derived(songs.filter((s) => songLinks.has(s)).map((s) => [s, s.title.toLowerCase()] as const));

  type Match = { kind: 'artist'; node: GNode; key: string } | { kind: 'song'; song: Song; key: string };

  /** 0: starts with the query, 1: a word starts with it, 2: contains it, -1: no match. */
  function score(text: string, q: string): number {
    if (text.startsWith(q)) return 0;
    if (text.split(/[\s&,.()'"-]+/).some((w) => w.startsWith(q))) return 1;
    return text.includes(q) ? 2 : -1;
  }

  // Artists and songs together: best match first, an artist before a song on a tie, then the better known.
  const matches = $derived.by((): Match[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(selected);
    const takenLinks = new Set(links);
    const scored: [number, number, number, Match][] = [];
    for (const n of nodes) {
      if (taken.has(n)) continue;
      let sc = score(n.name.toLowerCase(), q);
      if (sc < 0 && n.search.includes(q)) sc = 2;
      if (sc >= 0) scored.push([sc, 0, -n.collaborators, { kind: 'artist', node: n, key: `a:${n.id}` }]);
    }
    for (const [s, title] of songTitles) {
      const sc = score(title, q);
      if (sc < 0 || songLinks.get(s)!.every((l) => takenLinks.has(l))) continue;
      scored.push([sc, 1, -s.weeks, { kind: 'song', song: s, key: `s:${s.id}` }]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    return scored.slice(0, 8).map((x) => x[3]);
  });

  function pick(m: Match) {
    if (m.kind === 'artist') selected = [...selected, m.node];
    else links = [...links, ...songLinks.get(m.song)!.filter((l) => !links.includes(l))];
    query = '';
    active = 0;
  }

  function remove(n: GNode) {
    selected = selected.filter((s) => s !== n);
  }

  function removeLink(l: GLink) {
    links = links.filter((s) => s !== l);
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      active = Math.min(active + 1, matches.length - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      active = Math.max(active - 1, 0);
      e.preventDefault();
    } else if (e.key === 'Enter' && matches[active]) {
      pick(matches[active]);
    } else if (e.key === 'Escape') {
      query = '';
    } else if (e.key === 'Backspace' && query === '') {
      if (links.length) links = links.slice(0, -1);
      else if (selected.length) selected = selected.slice(0, -1);
    }
  }
</script>

<div class="search">
  <div class="field">
    {#each selected as n (n.id)}
      <span class="chip">
        {n.name}
        <button aria-label="Remove {n.name}" onclick={() => remove(n)}>×</button>
      </span>
    {/each}
    {#each links as l (l.source.id + '~' + l.target.id)}
      <span class="chip link">
        {l.source.name} × {l.target.name}
        <button aria-label="Remove {l.source.name} × {l.target.name}" onclick={() => removeLink(l)}>×</button>
      </span>
    {/each}
    <input
      type="search"
      placeholder={selected.length || links.length ? 'Add an artist or song' : 'Find an artist or song'}
      aria-label="Find an artist or song"
      bind:value={query}
      oninput={() => {
        active = 0;
        open = true;
      }}
      onfocus={() => (open = true)}
      onblur={() => setTimeout(() => (open = false), 150)}
      onkeydown={key}
    />
  </div>
  {#if open && matches.length}
    <ul role="listbox">
      {#each matches as m, i (m.key)}
        <li role="option" aria-selected={i === active}>
          <button class={{ active: i === active }} onmousedown={(e) => e.preventDefault()} onclick={() => pick(m)}>
            {#if m.kind === 'artist'}
              {#if faces?.has(m.node.id)}
                <span class="head" aria-hidden="true"><img src="faces/{m.node.id}.webp" alt="" /></span>
              {:else}
                <span class="dot" aria-hidden="true"></span>
              {/if}
              <span class="text">
                <span class="name">{m.node.name}</span>
                <span class="facts">
                  <strong>{plural(m.node.collaborators, 'collaborator')}</strong> · {plural(m.node.collabSongs, 'shared hit')} ·
                  {years(m.node)}
                </span>
              </span>
            {:else}
              <span class="note" aria-hidden="true">♪</span>
              <span class="text">
                <span class="name">{m.song.title}</span>
                <span class="facts clip">{m.song.credit} · {m.song.debut.slice(0, 4)} · <strong>#{m.song.peak}</strong></span>
              </span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search {
    position: relative;
    width: 340px;
    max-width: 100%;
  }
  .field {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  input {
    flex: 1;
    min-width: 120px;
    font: inherit;
    color: var(--ink);
    background: transparent;
    border: none;
    outline: none;
    padding: 4px 6px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px 2px 2px 8px;
    border-radius: 12px;
    background: rgba(243, 196, 107, 0.16);
    color: #ffe2a8;
    font-size: 13px;
  }
  .chip.link {
    background: rgba(255, 214, 140, 0.1);
    border: 1px solid rgba(255, 214, 140, 0.35);
  }
  .chip button {
    border: none;
    background: none;
    padding: 0 6px;
    color: inherit;
  }
  ul {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    margin: 0;
    padding: 4px;
    list-style: none;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    backdrop-filter: blur(6px);
  }
  li button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border: none;
    background: none;
    text-align: left;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .facts {
    color: var(--dim);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .facts strong {
    color: #ffe2a8;
    font-weight: 600;
  }
  .note {
    display: grid;
    place-items: center;
    color: #ffd68c;
    font-size: 16px;
  }
  .facts.clip {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .head,
  .dot,
  .note {
    flex: none;
    width: 28px;
    height: 28px;
  }
  .head {
    position: relative;
    overflow: hidden;
    border-radius: 50%;
  }
  .head img {
    position: absolute;
    width: 56px;
    height: 56px;
    left: -14px;
    top: -10px;
    filter: grayscale(1) contrast(1.1);
  }
  .dot {
    background: radial-gradient(circle, #f4f1ff 0 4px, rgba(180, 195, 255, 0.35) 5px, transparent 12px);
  }
  li button.active,
  li button:hover {
    background: rgba(255, 255, 255, 0.1);
  }
</style>
