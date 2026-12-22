<script lang="ts">
  // Top N hits against distinct collaborators for the artists in the era, on log scales. Artists with a photo are
  // drawn as their face, the rest as small dots. Clicking an artist selects it on the map.
  import { countInRange, type GNode } from './data';
  import type { EraView } from './era';

  interface Props {
    view: EraView;
    topN: number;
    /** "" for the whole history, else " in 1990–1999". */
    eraNote: string;
    faces: Set<string> | null;
    onpick: (node: GNode) => void;
    onclose: () => void;
  }

  let { view, topN, eraNote, faces, onpick, onclose }: Props = $props();

  let w = $state(800);
  let h = $state(520);
  const pad = { l: 56, r: 24, t: 16, b: 46 };
  let hover = $state.raw<Pt | null>(null);

  type Pt = { node: GNode; hits: number; collabs: number; face: boolean; x: number; y: number };

  // Small deterministic jitter so artists on the same whole-number spot do not hide each other.
  const jitter = (id: string, salt: number) => {
    let x = salt;
    for (let i = 0; i < id.length; i++) x = (x * 31 + id.charCodeAt(i)) | 0;
    return ((x >>> 0) % 1000) / 1000 - 0.5;
  };

  const data = $derived(
    view.nodes.map((node) => ({
      node,
      hits: Math.max(1, countInRange(node.hitTimes, view.start, view.end)),
      collabs: view.degree.get(node) ?? 1,
      face: !!faces?.has(node.id),
    })),
  );
  const maxHits = $derived(Math.max(2, ...data.map((d) => d.hits)));
  const maxCollabs = $derived(Math.max(2, ...data.map((d) => d.collabs)));
  // Log scales from a little below 1, so artists with one hit or one collaborator clear the axes.
  const LO = 0.7;
  const lx = (v: number) => pad.l + (Math.log(v / LO) / Math.log((maxHits * 1.15) / LO)) * (w - pad.l - pad.r);
  const ly = (v: number) => h - pad.b - (Math.log(v / LO) / Math.log((maxCollabs * 1.15) / LO)) * (h - pad.t - pad.b);

  const points = $derived.by(() => {
    const pts: Pt[] = data.map((d) => ({
      ...d,
      x: lx(d.hits + (d.hits < 8 ? jitter(d.node.id, 1) * 0.5 : 0)),
      y: ly(d.collabs + (d.collabs < 8 ? jitter(d.node.id, 7) * 0.5 : 0)),
    }));
    // Dots first, then faces, the biggest names on top.
    return pts.sort((a, b) => +a.face - +b.face || a.hits * a.collabs - b.hits * b.collabs);
  });

  const TICKS = [1, 2, 5, 10, 20, 50, 100, 200];
  const xTicks = $derived(TICKS.filter((t) => t <= maxHits * 1.15));
  const yTicks = $derived(TICKS.filter((t) => t <= maxCollabs * 1.15));
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
</script>

<div class="scatter" role="dialog" aria-label="Top {topN} hits against collaborators">
  <button class="close" aria-label="Close" onclick={onclose}>×</button>
  <h2>Hits vs collaborators{eraNote}</h2>
  <p class="sub">
    Each artist in the collaboration network: Top {topN} hits (solo ones included) across, distinct collaborators up. Both
    scales are logarithmic. Click an artist to find them in the network.
  </p>
  <div class="plot" bind:clientWidth={w} bind:clientHeight={h}>
    <svg width={w} height={h} aria-hidden="true">
      {#each xTicks as t (t)}
        <line class="grid" x1={lx(t)} x2={lx(t)} y1={pad.t} y2={h - pad.b} />
        <text class="tick" x={lx(t)} y={h - pad.b + 16} text-anchor="middle">{t}</text>
      {/each}
      {#each yTicks as t (t)}
        <line class="grid" x1={pad.l} x2={w - pad.r} y1={ly(t)} y2={ly(t)} />
        <text class="tick" x={pad.l - 8} y={ly(t) + 4} text-anchor="end">{t}</text>
      {/each}
      <text class="axis" x={(pad.l + w - pad.r) / 2} y={h - 6} text-anchor="middle">Top {topN} hits →</text>
      <text class="axis" transform="translate(14,{(pad.t + h - pad.b) / 2}) rotate(-90)" text-anchor="middle"
        >Distinct collaborators →</text
      >
      <text class="corner" x={pad.l + 10} y={pad.t + 14}>Collaborates widely, few hits</text>
      <text class="corner" x={w - pad.r - 10} y={h - pad.b - 10} text-anchor="end">Many hits, mostly solo</text>
      {#each points as p (p.node.id)}
        {#if !p.face}
          <circle class="dot" cx={p.x} cy={p.y} r="2.5" />
        {/if}
      {/each}
    </svg>
    {#each points as p (p.node.id)}
      <button
        class={['pt', { face: p.face }]}
        style="left:{p.x}px;top:{p.y}px"
        aria-label="{p.node.name}: {plural(p.hits, 'hit')}, {plural(p.collabs, 'collaborator')}"
        onpointerenter={() => (hover = p)}
        onpointerleave={() => hover === p && (hover = null)}
        onfocus={() => (hover = p)}
        onblur={() => hover === p && (hover = null)}
        onclick={() => onpick(p.node)}
      >
        {#if p.face}<span class="head"><img src="faces/{p.node.id}.webp" alt="" loading="lazy" /></span>{/if}
      </button>
    {/each}
    {#if hover}
      <div class={['label', { flip: hover.x > w - 200 }]} style="left:{hover.x}px;top:{hover.y}px">
        <strong>{hover.node.name}</strong>
        <span>{plural(hover.hits, 'hit')} · <b>{plural(hover.collabs, 'collaborator')}</b></span>
      </div>
    {/if}
  </div>
</div>

<style>
  .scatter {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -54%);
    width: min(920px, calc(100% - 40px));
    height: min(640px, calc(100% - 220px));
    display: flex;
    flex-direction: column;
    padding: 14px 18px 12px;
    background: rgba(7, 10, 24, 0.98);
    border: 1px solid var(--line);
    border-radius: 10px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6);
    z-index: 4;
  }
  h2 {
    margin: 0 24px 2px 0;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-weight: 400;
    font-size: 20px;
  }
  .sub {
    margin: 0 0 6px;
    color: var(--dim);
    font-size: 12px;
  }
  .close {
    position: absolute;
    top: 8px;
    right: 10px;
    border: none;
    background: none;
    font-size: 18px;
    line-height: 1;
    padding: 2px 6px;
  }
  .plot {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  .grid {
    stroke: rgba(255, 255, 255, 0.07);
  }
  .tick {
    fill: var(--dim);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .axis {
    fill: var(--ink);
    font-size: 12px;
  }
  .corner {
    fill: rgba(243, 236, 220, 0.35);
    font-size: 11px;
    font-style: italic;
  }
  .dot {
    fill: rgba(200, 210, 255, 0.45);
  }
  .pt {
    position: absolute;
    width: 9px;
    height: 9px;
    margin: -4.5px 0 0 -4.5px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
  }
  .pt.face {
    width: 30px;
    height: 30px;
    margin: -15px 0 0 -15px;
  }
  .pt:hover,
  .pt:focus-visible {
    z-index: 2;
    outline: 2px solid #ffd88a;
    outline-offset: 1px;
  }
  /* The whole cut-out (it is transparent around the head), not a crop. */
  .head {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .head img {
    position: absolute;
    width: 60px;
    height: 60px;
    left: -15px;
    top: -10.8px;
    filter: grayscale(1) contrast(1.1) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8));
  }
  .label {
    position: absolute;
    transform: translate(12px, -50%);
    display: flex;
    flex-direction: column;
    padding: 4px 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    z-index: 3;
  }
  .label.flip {
    transform: translate(calc(-100% - 12px), -50%);
  }
  .label span {
    color: var(--dim);
  }
  .label b {
    color: #ffd88a;
    font-weight: 600;
  }
</style>
