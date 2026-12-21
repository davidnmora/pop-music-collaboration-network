<script lang="ts">
  interface Props {
    minYear: number;
    maxYear: number;
    hist: number[];
    start: number;
    end: number;
    /** Called when the visitor touches the timeline, so play can pause. */
    ontouch: () => void;
  }

  let { minYear, maxYear, hist, start = $bindable(), end = $bindable(), ontouch }: Props = $props();

  let width = $state(800);
  const height = 78;
  const barTop = 8;
  const barBottom = 50;
  const pad = 14;

  const maxCount = $derived(Math.max(...hist));
  const bars = $derived(hist.map((count, i) => ({ year: minYear + i, h: (count / maxCount) * (barBottom - barTop) })));
  const x = (year: number) => pad + ((year - minYear) / (maxYear - minYear)) * (width - 2 * pad);
  const yearAt = (px: number) => minYear + ((px - pad) / (width - 2 * pad)) * (maxYear - minYear);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const decades = $derived(
    Array.from({ length: Math.floor(maxYear / 10) - Math.ceil(minYear / 10) + 1 }, (_, i) => Math.ceil(minYear / 10) * 10 + i * 10),
  );

  type Drag = { kind: 'start' | 'end' | 'move'; offset: number; width: number };
  let drag: Drag | null = null;
  let svg: SVGSVGElement;

  function localX(e: PointerEvent): number {
    return e.clientX - svg.getBoundingClientRect().left;
  }

  function begin(e: PointerEvent, kind: Drag['kind']) {
    e.stopPropagation();
    ontouch();
    const y = yearAt(localX(e));
    drag = { kind, offset: y - start, width: end - start };
    svg.setPointerCapture(e.pointerId);
  }

  function backgroundDown(e: PointerEvent) {
    ontouch();
    const y = yearAt(localX(e));
    // Move the nearer handle to the pointer, then keep dragging it.
    const kind = Math.abs(y - start) < Math.abs(y - end) ? 'start' : 'end';
    drag = { kind, offset: 0, width: end - start };
    svg.setPointerCapture(e.pointerId);
    move(e);
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    const y = yearAt(localX(e));
    if (drag.kind === 'start') start = clamp(Math.round(y), minYear, end - 1);
    else if (drag.kind === 'end') end = clamp(Math.round(y), start + 1, maxYear);
    else {
      const s = clamp(Math.round(y - drag.offset), minYear, maxYear - drag.width);
      start = s;
      end = s + drag.width;
    }
  }

  function up() {
    drag = null;
  }

  function key(e: KeyboardEvent, kind: Drag['kind']) {
    const step = e.shiftKey ? 5 : 1;
    let d = 0;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') d = -step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') d = step;
    else return;
    e.preventDefault();
    ontouch();
    if (kind === 'start') start = clamp(Math.round(start) + d, minYear, end - 1);
    else if (kind === 'end') end = clamp(Math.round(end) + d, start + 1, maxYear);
    else {
      const w = end - start;
      const s = clamp(Math.round(start) + d, minYear, maxYear - w);
      start = s;
      end = s + w;
    }
  }
</script>

<div class="timeline" bind:clientWidth={width}>
  <svg
    bind:this={svg}
    {width}
    {height}
    onpointerdown={backgroundDown}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    role="presentation"
  >
    {#each bars as b (b.year)}
      <rect
        class={{ bar: true, inside: b.year >= Math.floor(start) && b.year < end }}
        x={x(b.year) + 0.5}
        y={barBottom - b.h}
        width={Math.max(1, x(b.year + 1) - x(b.year) - 1)}
        height={b.h}
      />
    {/each}
    {#each decades as d (d)}
      <line class="tick" x1={x(d)} x2={x(d)} y1={barBottom} y2={barBottom + 4} />
      <text class="tick-label" x={x(d)} y={barBottom + 16}>{d}</text>
    {/each}

    <rect
      class="window"
      x={x(start)}
      y={barTop - 4}
      width={Math.max(0, x(end) - x(start))}
      height={barBottom - barTop + 4}
      role="slider"
      tabindex="0"
      aria-label="Era window"
      aria-valuemin={minYear}
      aria-valuemax={maxYear}
      aria-valuenow={Math.floor(start)}
      aria-valuetext="{Math.floor(start)} to {Math.ceil(end) - 1}"
      onpointerdown={(e) => begin(e, 'move')}
      onkeydown={(e) => key(e, 'move')}
    />
    {#each [['start', start], ['end', end]] as const as [kind, v] (kind)}
      <g
        class="handle"
        transform="translate({x(v)},0)"
        role="slider"
        tabindex="0"
        aria-label={kind === 'start' ? 'Era start' : 'Era end'}
        aria-valuemin={minYear}
        aria-valuemax={maxYear}
        aria-valuenow={Math.round(v)}
        onpointerdown={(e) => begin(e, kind)}
        onkeydown={(e) => key(e, kind)}
      >
        <rect class="hit" x="-18" y="0" width="36" height={barBottom + 8} />
        <line y1={barTop - 4} y2={barBottom} />
        <rect class="grip" x="-7" y={(barTop + barBottom) / 2 - 15} width="14" height="30" rx="5" />
        <line class="notch" x1="-2" x2="-2" y1={(barTop + barBottom) / 2 - 7} y2={(barTop + barBottom) / 2 + 7} />
        <line class="notch" x1="2" x2="2" y1={(barTop + barBottom) / 2 - 7} y2={(barTop + barBottom) / 2 + 7} />
      </g>
    {/each}
  </svg>
</div>

<style>
  .timeline {
    width: 100%;
    user-select: none;
    touch-action: none;
  }
  svg {
    display: block;
    cursor: pointer;
  }
  .bar {
    fill: rgba(150, 165, 230, 0.28);
  }
  .bar.inside {
    fill: rgba(243, 196, 107, 0.75);
  }
  .tick {
    stroke: var(--dim);
  }
  .tick-label {
    fill: var(--dim);
    font-size: 11px;
    text-anchor: middle;
  }
  .window {
    fill: rgba(243, 196, 107, 0.07);
    stroke: rgba(243, 196, 107, 0.25);
    cursor: grab;
  }
  .handle {
    cursor: ew-resize;
  }
  .handle .hit {
    fill: transparent;
  }
  .handle line {
    stroke: var(--accent);
    stroke-width: 2;
  }
  .handle .grip {
    fill: var(--accent);
    stroke: rgba(3, 4, 10, 0.6);
    filter: drop-shadow(0 0 4px rgba(243, 196, 107, 0.5));
    transition: transform 0.12s;
  }
  .handle:hover .grip,
  .handle:focus-visible .grip {
    fill: #ffd88a;
  }
  .handle .notch {
    stroke: rgba(30, 22, 5, 0.8);
    stroke-width: 1.2;
  }
  .handle:focus-visible,
  .window:focus-visible {
    outline: 2px solid var(--accent);
  }
</style>
