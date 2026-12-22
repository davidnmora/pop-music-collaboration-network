<script lang="ts">
  import { flip } from 'svelte/animate';
  import { fade } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import type { GNode } from './data';
  import { METRICS, type EraStats, type Metric } from './stats';

  interface Props {
    stats: EraStats | null;
    selected: GNode[];
    metric: Metric;
    ontoggle: (node: GNode) => void;
    onhover: (node: GNode | null) => void;
    onclose: () => void;
    /** Artist ids with a face cut-out, shown after the name. */
    faces: Set<string> | null;
  }

  let { stats, selected, metric = $bindable(), ontoggle, onhover, onclose, faces }: Props = $props();
  // The plain measures on the first row; the graph-theory ones below, under their proper names.
  const BASIC = METRICS.filter((m) => m.key === 'collaborators' || m.key === 'songs');
  const ADVANCED = METRICS.filter((m) => m.key === 'bridge' || m.key === 'reach' || m.key === 'eigenvector');
  const COL: Record<Metric, string> = {
    collaborators: 'Collaborators',
    songs: 'Shared songs',
    bridge: 'Betweenness',
    reach: 'Closeness',
    eigenvector: 'Eigenvector centrality',
  };
  const FULL: Partial<Record<Metric, string>> = { bridge: 'Betweenness centrality', reach: 'Closeness centrality',
    eigenvector: 'Eigenvector centrality',
  };

  const TOP = 25;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const move = { duration: still ? 0 : 600, easing: cubicOut };
  const info = $derived(METRICS.find((m) => m.key === metric) ?? METRICS[0]);
  const chosen = $derived(new Set(selected));

  const rows = $derived.by(() => {
    if (!stats) return { top: [], extra: [] };
    const s = stats;
    const list = s.top[info.key];
    const max = list.length ? s.byNode.get(list[0])![info.key] : 0;
    const row = (node: GNode) => {
      const st = s.byNode.get(node)!;
      const value = st[info.key];
      return { node, rank: st.rank[info.key], value: info.format(value), share: max > 0 ? value / max : 0 };
    };
    const top = list.slice(0, TOP).map(row);
    const inTop = new Set(list.slice(0, TOP));
    const extra = selected
      .filter((n) => !inTop.has(n) && s.byNode.has(n))
      .map(row)
      .sort((a, b) => a.rank - b.rank);
    return { top, extra };
  });

  const fmt = (v: number) => v.toLocaleString('en-US');
</script>

{#snippet item(r: { node: GNode; rank: number; value: string; share: number })}
    <button
      class={['row', { sel: chosen.has(r.node) }]}
      aria-pressed={chosen.has(r.node)}
      onclick={() => ontoggle(r.node)}
      onpointerenter={() => onhover(r.node)}
      onpointerleave={() => onhover(null)}
      onfocus={() => onhover(r.node)}
      onblur={() => onhover(null)}
    >
      <span class="rank">{r.rank}</span>
      <span class="name"
        ><span class="nm">{r.node.name}</span>{#if faces?.has(r.node.id)}<span class="head" aria-hidden="true"
            ><img src="faces/{r.node.id}.webp" alt="" /></span
          >{/if}</span
      >
      <span class="value">{r.value}</span>
      <span class="track"><span
          class="bar"
          style="width:{(r.share * 100).toFixed(1)}%;--mix:{Math.round(r.share * 100)}%"
        ></span></span>
    </button>
{/snippet}

<aside class="rankings" aria-label="Rankings">
  <button class="close" aria-label="Close rankings" onclick={onclose}>×</button>
  <h2>Rankings in this era</h2>
  <div class="metrics" role="group" aria-label="Rank by">
    <span class="by">Rank by:</span>
    <div class="row-btns">
      {#each BASIC as m (m.key)}
        <button aria-pressed={metric === m.key} onclick={() => (metric = m.key)} title="{m.blurb}. {m.term}.">{m.label}</button>
      {/each}
    </div>
    <div class="row-btns">
      {#each ADVANCED as m (m.key)}
        <button aria-pressed={metric === m.key} onclick={() => (metric = m.key)} title="{m.blurb}. {m.term}.">{FULL[m.key]}</button>
      {/each}
    </div>
  </div>
  <p class="blurb">{info.blurb}. <span class="term">{info.term}.</span></p>
  {#if stats}
    <div class="cols" aria-hidden="true">
      <span>#</span><span>Artist</span><span>{COL[info.key]}</span>
    </div>
    <ol>
      {#each rows.top as r (r.node.id)}
        <li animate:flip={move} in:fade={{ duration: still ? 0 : 250, delay: still ? 0 : 300 }}>{@render item(r)}</li>
      {/each}
    </ol>
    {#if rows.extra.length}
      <hr />
      <ol>
        {#each rows.extra as r (r.node.id)}
          <li animate:flip={move}>{@render item(r)}</li>
        {/each}
      </ol>
    {/if}
    <p class="summary">
      {fmt(stats.n)} artists in {fmt(stats.clusters)} cluster{stats.clusters === 1 ? '' : 's'}; the largest holds
      {fmt(stats.largest)} ({stats.n ? Math.round((stats.largest / stats.n) * 100) : 0}%)
    </p>
  {:else}
    <p class="blurb">Computing…</p>
  {/if}
</aside>

<style>
  .rankings {
    position: relative;
    min-height: 0;
    overflow: auto;
    padding: 10px 12px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 13px;
    pointer-events: auto;
  }
  h2 {
    margin: 0 24px 6px 0;
    font-size: 13px;
    color: var(--dim);
    font-weight: 500;
  }
  .close {
    position: absolute;
    top: 6px;
    right: 8px;
    border: none;
    background: none;
    font-size: 18px;
    line-height: 1;
    padding: 2px 6px;
  }
  .metrics {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .by {
    color: var(--dim);
    font-size: 12px;
  }
  .row-btns {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .metrics button {
    flex: 1 1 auto;
    padding: 3px 5px;
    white-space: nowrap;
    font-size: 12px;
  }
  .blurb {
    margin: 6px 0 8px;
    color: var(--dim);
    font-size: 12px;
    line-height: 1.35;
  }
  .term {
    opacity: 0.7;
    font-style: italic;
  }
  .cols {
    display: grid;
    grid-template-columns: 2em 1fr auto;
    column-gap: 6px;
    padding: 0 4px 3px;
    margin-bottom: 2px;
    border-bottom: 1px solid var(--line);
    color: var(--dim);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .cols span:first-child {
    text-align: right;
  }
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: grid;
    grid-template-columns: 2em 1fr auto;
    column-gap: 6px;
    align-items: baseline;
    width: 100%;
    padding: 3px 4px 4px;
    border: none;
    border-radius: 4px;
    background: none;
    text-align: left;
    font-variant-numeric: tabular-nums;
  }
  .row:hover {
    background: rgba(255, 255, 255, 0.06);
  }
  .rank {
    color: var(--dim);
    text-align: right;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .head {
    position: relative;
    flex: none;
    width: 18px;
    height: 18px;
    overflow: hidden;
    border-radius: 50%;
  }
  .head img {
    position: absolute;
    width: 36px;
    height: 36px;
    left: -9px;
    top: -6.5px;
    filter: grayscale(1) contrast(1.1);
  }
  .value {
    color: var(--dim);
  }
  .track {
    grid-column: 2 / 4;
    height: 3px;
    margin-top: 3px;
    background: rgba(255, 255, 255, 0.05);
    border-radius: 1px;
  }
  .bar {
    display: block;
    height: 100%;
    /* Gold for the leaders, fading to grey as the bar shortens. */
    background: color-mix(in srgb, #f3c46b var(--mix), rgba(200, 210, 255, 0.4));
    transition:
      width 0.6s cubic-bezier(0.215, 0.61, 0.355, 1),
      background-color 0.6s;
    border-radius: 1px;
  }
  .row.sel .name,
  .row.sel .value,
  .row.sel .rank {
    color: #ffe2a8;
  }
  .row.sel .bar {
    background: #ffe2a8;
  }
  hr {
    margin: 6px 0;
    border: none;
    border-top: 1px dashed var(--line);
  }
  .summary {
    margin: 8px 0 0;
    color: var(--dim);
    font-size: 12px;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
