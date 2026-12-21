<script lang="ts">
  import type { GNode } from './data';

  interface Props {
    nodes: GNode[];
    selected: GNode[];
    /** Artist ids with a face cut-out, shown beside their name. */
    faces: Set<string> | null;
  }

  let { nodes, selected = $bindable(), faces }: Props = $props();
  const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  const years = (n: GNode) => {
    const a = n.firstCollab.slice(0, 4);
    const b = n.lastCollab.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  };

  let query = $state('');
  let active = $state(0);
  let open = $state(false);

  const matches = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(selected);
    const scored: [number, GNode][] = [];
    for (const n of nodes) {
      if (taken.has(n)) continue;
      const name = n.name.toLowerCase();
      let score: number;
      if (name.startsWith(q)) score = 0;
      else if (name.split(/[\s&,.-]+/).some((w) => w.startsWith(q))) score = 1;
      else if (n.search.includes(q)) score = 2;
      else continue;
      scored.push([score, n]);
    }
    scored.sort((a, b) => a[0] - b[0] || b[1].collaborators - a[1].collaborators);
    return scored.slice(0, 8).map(([, n]) => n);
  });

  function pick(n: GNode) {
    selected = [...selected, n];
    query = '';
    active = 0;
  }

  function remove(n: GNode) {
    selected = selected.filter((s) => s !== n);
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
    } else if (e.key === 'Backspace' && query === '' && selected.length) {
      selected = selected.slice(0, -1);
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
    <input
      type="search"
      placeholder={selected.length ? 'Add another artist' : 'Find an artist'}
      aria-label="Find an artist"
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
      {#each matches as n, i (n.id)}
        <li role="option" aria-selected={i === active}>
          <button class={{ active: i === active }} onmousedown={(e) => e.preventDefault()} onclick={() => pick(n)}>
            {#if faces?.has(n.id)}
              <span class="head" aria-hidden="true"><img src="faces/{n.id}.webp" alt="" /></span>
            {:else}
              <span class="dot" aria-hidden="true"></span>
            {/if}
            <span class="text">
              <span class="name">{n.name}</span>
              <span class="facts">
                <strong>{plural(n.collaborators, 'collaborator')}</strong> · {plural(n.collabSongs, 'shared hit')} ·
                {years(n)}
              </span>
            </span>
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
  .head,
  .dot {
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
