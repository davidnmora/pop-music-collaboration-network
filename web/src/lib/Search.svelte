<script lang="ts">
  import type { GNode } from './data';

  interface Props {
    nodes: GNode[];
    selected: GNode[];
  }

  let { nodes, selected = $bindable() }: Props = $props();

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
            <span>{n.name}</span>
            <span class="count">{n.collaborators}</span>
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
    justify-content: space-between;
    border: none;
    background: none;
    text-align: left;
  }
  li button.active,
  li button:hover {
    background: rgba(255, 255, 255, 0.1);
  }
  .count {
    color: var(--dim);
    font-size: 12px;
  }
</style>
