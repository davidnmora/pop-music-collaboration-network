<script lang="ts">
  import { onMount } from 'svelte';
  import { select } from 'd3-selection';
  import 'd3-transition';
  import { zoom as d3zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
  import { quadtree, type Quadtree } from 'd3-quadtree';
  import {
    applyPositions,
    loadGraph,
    other,
    positionsAt,
    type GLink,
    type GMember,
    type GNode,
    type Graph,
    type Song,
  } from './lib/data';
  import { eraView, histogram, type EraView } from './lib/era';
  import { Renderer, distToLink, nodeRadius, type Box, type Transform } from './lib/renderer';
  import Timeline from './lib/Timeline.svelte';
  import Search from './lib/Search.svelte';
  import Rankings from './lib/Rankings.svelte';
  import { METRICS, eraStats, type EraStats, type Metric } from './lib/stats';

  let graph = $state.raw<Graph | null>(null);
  let start = $state(1958);
  let end = $state(2027);
  let playing = $state(false);
  let mode = $state<'grow' | 'drift'>('grow');
  let speed = $state(1);
  let showMembers = $state(true);
  /** Moving: positions follow the era's end through yearly keyframes. Fixed: every artist in its final place. */
  let layoutMode = $state<'moving' | 'fixed'>('moving');
  let selected = $state.raw<GNode[]>([]);
  let hoverNode = $state.raw<GNode | null>(null);
  let hoverLink = $state.raw<GLink | null>(null);
  /** The hover came from the rankings list, not the canvas: light the star but show no tooltip. */
  let hoverFromList = $state(false);
  let showRankings = $state(false);
  let rankMetric = $state<Metric>('collaborators');
  let pointer = $state({ x: 0, y: 0 });
  let ticker = $state<{ song: Song; key: number }[]>([]);

  let canvas: HTMLCanvasElement;
  let headerEl = $state<HTMLElement>();
  let yearEl = $state<HTMLElement>();
  let footerEl = $state<HTMLElement>();
  let width = $state(0);
  let height = $state(0);
  let renderer: Renderer;
  let transform: Transform = { k: 1, x: 0, y: 0 };
  let zoomBehavior: ZoomBehavior<HTMLCanvasElement, unknown>;
  let opening = $state(false);
  let urlReady = false;
  let aboutEl = $state<HTMLDialogElement>();
  const SPEEDS = [0.5, 1, 2, 4];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const view = $derived<EraView | null>(graph ? eraView(graph, start, end) : null);
  const hist = $derived(graph ? histogram(graph) : []);

  // Network statistics: ~30 ms for the whole era, so computed only when shown, and throttled while playing.
  // They may lag the view during play: a node can be missing from stats.byNode.
  let stats = $state.raw<EraStats | null>(null);
  let statsView: EraView | null = null;
  let statsAt = 0;
  const STATS_MS = 350;
  const needStats = $derived(showRankings || !!hoverNode || selected.length === 1);
  function computeStats(v: EraView) {
    stats = eraStats(v);
    statsView = v;
    statsAt = performance.now();
  }
  $effect(() => {
    const v = view;
    if (!v || !needStats || v === statsView) return;
    const wait = playing ? STATS_MS - (performance.now() - statsAt) : 0;
    if (wait <= 0) {
      computeStats(v);
      return;
    }
    // Trailing run: a newer view cancels this one, and stopping play recomputes at once.
    const t = setTimeout(() => computeStats(v), wait);
    return () => clearTimeout(t);
  });
  const nodeStats = (n: GNode | null | undefined) => (n ? stats?.byNode.get(n) : undefined);

  // Membership tethers between artists present in the era.
  const members = $derived<GMember[]>(
    graph && view && showMembers
      ? graph.membership.filter((m) => view.degree.has(m.member) && view.degree.has(m.group))
      : [],
  );
  const shownMembers = $derived(new Set(members));

  // What stays lit: selected artists and their in-era collaborators, or the hovered artist's.
  const focus = $derived(hoverNode && !selected.includes(hoverNode) ? [...selected, hoverNode] : selected);
  const lit = $derived.by(() => {
    if (!view || focus.length === 0) return null;
    const s = new Set<GNode>(focus);
    for (const n of focus) for (const l of n.links) if (view.linkSongs.has(l)) s.add(other(l, n));
    for (const n of focus) for (const m of n.members) if (shownMembers.has(m)) s.add(m.member === n ? m.group : m.member);
    return s;
  });
  const strong = $derived.by(() => {
    if (!view || focus.length === 0) return null;
    const s = new Set<GLink>();
    const f = new Set(focus);
    const between = selected.length >= 2;
    for (const n of focus)
      for (const l of n.links)
        if (view.linkSongs.has(l) && (!between || (f.has(l.source) && f.has(l.target)) || n === hoverNode)) s.add(l);
    return s;
  });
  const betweenLinks = $derived.by(() => {
    if (!view || selected.length < 2) return [];
    const f = new Set(selected);
    return view.links.filter((l) => f.has(l.source) && f.has(l.target));
  });

  const yearLabel = $derived(
    Math.floor(start) === Math.ceil(end) - 1 ? `${Math.floor(start)}` : `${Math.floor(start)}–${Math.ceil(end) - 1}`,
  );

  // Positions: the moving layout at the era's end, or the fixed one. Switching glides between them.
  let moving: Float32Array | null = null;
  let glideFrom: Float32Array | null = null;
  let glideStart = 0;
  const GLIDE_MS = 900;

  function placeNodes(g: Graph, now: number): boolean {
    moving ??= new Float32Array(g.layout.fixed.length);
    const target = layoutMode === 'fixed' ? g.layout.fixed : positionsAt(g.layout, end, moving);
    if (!glideFrom) {
      applyPositions(g.nodes, target);
      return false;
    }
    const x = Math.min(1, (now - glideStart) / GLIDE_MS);
    applyPositions(g.nodes, target, glideFrom, x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    if (x >= 1) glideFrom = null;
    return x < 1;
  }

  function setLayoutMode(m: 'moving' | 'fixed') {
    if (!graph || m === layoutMode) return;
    glideFrom = new Float32Array(graph.layout.fixed.length);
    for (const n of graph.nodes) {
      glideFrom[n.index * 2] = n.x;
      glideFrom[n.index * 2 + 1] = n.y;
    }
    glideStart = performance.now();
    if (reducedMotion) glideFrom = null;
    layoutMode = m;
  }

  let frameRequested = false;
  function requestDraw() {
    if (frameRequested || !renderer || !view) return;
    frameRequested = true;
    requestAnimationFrame((now) => {
      frameRequested = false;
      if (!view || !graph) return;
      const gliding = placeNodes(graph, now);
      if (gliding) requestDraw();
      renderer.draw({
        width,
        height,
        dpr: devicePixelRatio || 1,
        transform,
        view,
        lit,
        strong,
        selected: new Set(selected),
        hoverNode,
        hoverLink,
        members,
        avoid: [headerEl, yearEl, ...document.querySelectorAll('main > aside, main > .left > aside')].filter(Boolean).map((el) => {
          const r = el!.getBoundingClientRect();
          return [r.left - 6, r.top - 6, r.right + 6, r.bottom + 6] as Box;
        }),
        bottomBand: footerEl ? footerEl.offsetHeight + 4 : 100,
        flare: playing && !reducedMotion,
      });
    });
  }

  $effect(() => {
    // Redraw whenever anything drawn changes.
    void [view, lit, strong, hoverNode, hoverLink, width, height, selected, playing, members, layoutMode];
    requestDraw();
  });

  function fit(g: Graph) {
    const k = Math.min(width / (g.size.width + 80), (height - 140) / (g.size.height + 80));
    return zoomIdentity.translate(width / 2, (height - 90) / 2).scale(k);
  }

  function resetView() {
    if (graph) select(canvas).transition().duration(600).call(zoomBehavior.transform, fit(graph));
  }

  onMount(() => {
    renderer = new Renderer(canvas);
    zoomBehavior = d3zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.2, 16])
      .on('zoom', (e) => {
        transform = { k: e.transform.k, x: e.transform.x, y: e.transform.y };
        requestDraw();
      });
    select(canvas).call(zoomBehavior).on('dblclick.zoom', null);
    loadGraph().then((g) => {
      graph = g;
      start = g.minYear;
      end = g.maxYear;
      select(canvas).call(zoomBehavior.transform, fit(g));
      const hadState = readUrl(g);
      urlReady = true;
      if (!hadState && !reducedMotion) {
        start = g.minYear;
        end = g.minYear + 1;
        mode = 'grow';
        speed = 4;
        opening = true;
        togglePlay();
      }
    });
    return () => clearTimeout(urlTimer);
  });

  // URL state: read once after load; written (debounced) on change, never while playing.
  const r1 = (v: number) => Math.round(v * 10) / 10;
  function readUrl(g: Graph): boolean {
    const q = new URLSearchParams(location.search);
    const clampYear = (v: string | null) => {
      if (v === null || v.trim() === '') return null;
      const x = Number(v);
      return Number.isFinite(x) ? r1(Math.min(g.maxYear, Math.max(g.minYear, x))) : null;
    };
    const from = clampYear(q.get('from'));
    const to = clampYear(q.get('to'));
    const s = from ?? g.minYear;
    const e = to ?? g.maxYear;
    if (e > s) {
      start = s;
      end = e;
    }
    const ids = (q.get('a') ?? '').split(',').filter(Boolean);
    const found = [...new Set(ids.map((id) => g.nodeById.get(id)).filter((n): n is GNode => !!n))];
    selected = found;
    if (q.get('layout') === 'fixed') layoutMode = 'fixed';
    if (q.get('members') === '0') showMembers = false;
    if (q.get('mode') === 'drift') mode = 'drift';
    const sp = Number(q.get('speed'));
    if (SPEEDS.includes(sp)) speed = sp;
    const rk = METRICS.find((m) => m.key === q.get('rank'));
    if (rk) {
      showRankings = true;
      rankMetric = rk.key;
    }
    return [...q.keys()].some((k) => ['from', 'to', 'a', 'layout', 'members', 'mode', 'speed', 'rank'].includes(k));
  }

  let urlTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    if (!graph || !urlReady) return;
    const g = graph;
    const q = new URLSearchParams();
    if (start > g.minYear) q.set('from', String(r1(start)));
    if (end < g.maxYear) q.set('to', String(r1(end)));
    if (selected.length) q.set('a', selected.map((n) => n.id).join(','));
    if (layoutMode === 'fixed') q.set('layout', 'fixed');
    if (!showMembers) q.set('members', '0');
    if (mode === 'drift') q.set('mode', 'drift');
    if (speed !== 1) q.set('speed', String(speed));
    if (showRankings) q.set('rank', rankMetric);
    if (playing) return;
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      const qs = q.toString();
      history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
    }, 300);
  });

  // Play: Grow advances the end; Drift slides the whole window.
  let last = 0;
  let raf = 0;
  function tick(now: number) {
    if (!playing || !graph) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const prevEnd = end;
    const step = dt * speed;
    if (end + step >= graph.maxYear) {
      if (mode === 'drift') start = graph.maxYear - (end - start);
      end = graph.maxYear;
      playing = false;
    } else {
      end += step;
      if (mode === 'drift') start += step;
    }
    passBy(prevEnd, end);
    raf = requestAnimationFrame(tick);
  }

  let tickerKey = 0;
  function passBy(from: number, to: number) {
    if (!graph) return;
    const fresh = graph.songs.filter((s) => s.t >= from && s.t < to);
    if (!fresh.length) return;
    ticker = [...ticker, ...fresh.map((song) => ({ song, key: tickerKey++ }))].slice(-5);
  }

  function togglePlay() {
    if (!graph) return;
    if (playing) {
      opening = false;
      playing = false;
      return;
    }
    if (end >= graph.maxYear - 0.01) {
      // Start over from the beginning of the current window.
      const w = end - start;
      if (mode === 'grow') end = Math.min(graph.maxYear, start + 1);
      else {
        start = graph.minYear;
        end = Math.min(graph.maxYear, start + Math.max(1, Math.min(w, 10)));
      }
    }
    ticker = [];
    playing = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function pause() {
    playing = false;
    opening = false;
    cancelAnimationFrame(raf);
  }

  // Hover and click.
  function pick(e: PointerEvent | MouseEvent): { node: GNode | null; link: GLink | null } {
    if (!view) return { node: null, link: null };
    // Positions move with time, so the tree is built from where nodes are now.
    const tree: Quadtree<GNode> = quadtree<GNode>().x((n) => n.x).y((n) => n.y).addAll(view.nodes);
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const lx = (px - transform.x) / transform.k;
    const ly = (py - transform.y) / transform.k;
    const near = tree.find(lx, ly, 30 / transform.k);
    if (near) {
      const r = nodeRadius(view.degree.get(near)!, transform.k);
      const d = Math.hypot(near.x * transform.k + transform.x - px, near.y * transform.k + transform.y - py);
      if (d <= Math.max(8, r + 4)) return { node: near, link: null };
    }
    let best: GLink | null = null;
    let bestD = 5;
    for (const l of view.links) {
      if (lit && !(strong?.has(l) || (lit.has(l.source) && lit.has(l.target)))) continue;
      const d = distToLink(l, px, py, transform);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return { node: null, link: best };
  }

  function onMove(e: PointerEvent) {
    if (e.buttons) return;
    const hit = pick(e);
    hoverNode = hit.node;
    hoverLink = hit.link;
    hoverFromList = false;
    pointer = { x: e.clientX, y: e.clientY };
  }

  function onClick(e: MouseEvent) {
    if (opening) pause();
    const { node } = pick(e);
    if (!node) return;
    toggleArtist(node);
  }

  function onKey(e: KeyboardEvent) {
    if (aboutEl?.open) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Escape') {
      if (selected.length === 1) selected = [];
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    }
  }

  function toggleArtist(n: GNode) {
    selected = selected.includes(n) ? selected.filter((s) => s !== n) : [...selected, n];
  }

  function hoverFromRankings(n: GNode | null) {
    if (n) {
      hoverNode = n;
      hoverLink = null;
      hoverFromList = true;
    } else if (hoverFromList) {
      hoverNode = null;
      hoverFromList = false;
    }
  }

  function addArtist(n: GNode) {
    if (!selected.includes(n)) selected = [...selected, n];
  }

  const detail = $derived.by(() => {
    if (!view || selected.length !== 1) return null;
    const node = selected[0];
    const collabs = node.links
      .filter((l) => view.linkSongs.has(l))
      .map((l) => ({ node: other(l, node), songs: l.songs.filter((s) => s.t >= start && s.t < end) }))
      .sort((a, b) => b.songs.length - a.songs.length || a.node.name.localeCompare(b.node.name));
    const songCount = new Set(collabs.flatMap((c) => c.songs.map((s) => s.id))).size;
    const groups = node.members.filter((m) => m.member === node && view.degree.has(m.group)).map((m) => m.group);
    const people = node.members.filter((m) => m.group === node && view.degree.has(m.member)).map((m) => m.member);
    return { node, collabs, songCount, groups, people };
  });

  const detailStats = $derived(nodeStats(detail?.node));
  const hoverStats = $derived(nodeStats(hoverNode));

  function openAbout() {
    pause();
    aboutEl?.showModal();
  }

  const year = (t: number) => Math.floor(t);
  const hoverInfo = $derived.by(() => {
    if (!view) return null;
    if (hoverNode) {
      const ls = hoverNode.links.filter((l) => view.linkSongs.has(l));
      const names = ls
        .map((l) => other(l, hoverNode!))
        .sort((a, b) => (view.degree.get(b) ?? 0) - (view.degree.get(a) ?? 0))
        .map((n) => n.name);
      const ms = hoverNode.members.filter((m) => shownMembers.has(m));
      const groups = ms.filter((m) => m.member === hoverNode).map((m) => m.group.name);
      const memberNames = ms.filter((m) => m.group === hoverNode).map((m) => m.member.name);
      return { kind: 'node' as const, node: hoverNode, names, groups, memberNames };
    }
    if (hoverLink) {
      const songs = hoverLink.songs.filter((s) => s.t >= start && s.t < end);
      return { kind: 'link' as const, link: hoverLink, songs };
    }
    return null;
  });
</script>

<svelte:window onkeydown={onKey} />

<main bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    style="width:{width}px;height:{height}px"
    class={{ pointer: hoverNode }}
    onpointermove={onMove}
    onpointerleave={() => {
      hoverNode = null;
      hoverLink = null;
    }}
    onclick={onClick}
  ></canvas>

  <header bind:this={headerEl} onfocusin={() => opening && pause()}>
    <h1>Hot 100 Constellations</h1>
    <p class="sub">
      Who shared a billing on a Billboard Top {graph?.meta.topN ?? 20} hit{#if view}: {view.nodes.length} artists,
        {view.links.length} collaborations in this era{/if}
    </p>
    {#if graph}
      <Search nodes={graph.nodes} bind:selected />
    {/if}
  </header>

  <div class="year" aria-live="polite" bind:this={yearEl}>{yearLabel}</div>

  {#if ticker.length && playing}
    <ol class="ticker">
      {#each ticker as { song, key } (key)}
        <li>{song.title} <span>· {song.credit} · {year(song.t)}</span></li>
      {/each}
    </ol>
  {/if}

  {#if detail}
    <aside class="detail" aria-label="Artist details">
      <button class="close" aria-label="Close details" onclick={() => (selected = [])}>×</button>
      <h2>{detail.node.name}</h2>
      {#if detail.node.billedNames.filter((b) => b !== detail.node.name).length}
        <div class="billed">Also billed as {detail.node.billedNames.filter((b) => b !== detail.node.name).join(', ')}</div>
      {/if}
      <div class="meta">
        {detail.collabs.length} collaborator{detail.collabs.length === 1 ? '' : 's'} · {detail.songCount} song{detail.songCount === 1 ? '' : 's'} in this era
      </div>
      {#if detailStats && stats}
        <table class="stats">
          <tbody>
            {#each METRICS as m (m.key)}
              <tr title={m.blurb}>
                <th scope="row">{m.label}</th>
                <td class="v">{m.format(detailStats[m.key])}</td>
                <td class={['r', { top: detailStats.rank[m.key] <= 10 }]}>#{detailStats.rank[m.key]} of {stats.n.toLocaleString('en-US')}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <div class="cluster">
          {#if detailStats.cluster === stats.largest}In the largest cluster, {detailStats.cluster.toLocaleString('en-US')} artists{:else}In a
            cluster of {detailStats.cluster.toLocaleString('en-US')} artist{detailStats.cluster === 1 ? '' : 's'}{/if}
        </div>
      {/if}
      {#if detail.groups.length}
        <div class="member">
          Member of
          {#each detail.groups as g, i (g.id)}{i ? ', ' : ' '}<button class="link" onclick={() => addArtist(g)}>{g.name}</button>{/each}
        </div>
      {/if}
      {#if detail.people.length}
        <div class="member">
          Members:
          {#each detail.people as p, i (p.id)}{i ? ', ' : ' '}<button class="link" onclick={() => addArtist(p)}>{p.name}</button>{/each}
        </div>
      {/if}
      <ul>
        {#each detail.collabs as c (c.node.id)}
          <li>
            <button class="link" onclick={() => addArtist(c.node)}>{c.node.name}</button>
            <span class="n">{c.songs.length}</span>
            {#each c.songs as s (s.id)}
              <div class="song">{s.title} <span>{year(s.t)} · #{s.peak}</span></div>
            {/each}
          </li>
        {/each}
      </ul>
    </aside>
  {/if}

  <div class={['left', { 'detail-open': !!detail }]}>
    {#if showRankings}
      <Rankings
        {stats}
        {selected}
        bind:metric={rankMetric}
        ontoggle={toggleArtist}
        onhover={hoverFromRankings}
        onclose={() => (showRankings = false)}
      />
    {/if}
    {#if betweenLinks.length}
      <aside class="between" aria-label="Between selected artists">
        <h2>Between selected artists</h2>
        <ul>
          {#each betweenLinks as l (l.source.id + l.target.id)}
            <li>
              <strong>{l.source.name} × {l.target.name}</strong>
              {#each l.songs.filter((s) => s.t >= start && s.t < end) as s (s.id)}
                <div class="song">{s.title} <span>{year(s.t)} · #{s.peak}</span></div>
              {/each}
            </li>
          {/each}
        </ul>
      </aside>
    {/if}
  </div>

  {#if hoverInfo && !hoverFromList}
    <div class="tip" style="left:{pointer.x + 14}px;top:{pointer.y + 14}px">
      {#if hoverInfo.kind === 'node'}
        <strong>{hoverInfo.node.name}</strong>
        <div class="meta">
          {hoverInfo.names.length} collaborator{hoverInfo.names.length === 1 ? '' : 's'} in this era{#if hoverStats}{' · '}<span class={{ top: hoverStats.rank.collaborators <= 10 }}>#{hoverStats.rank.collaborators}</span>{/if}
        </div>
        {#if hoverStats && stats}
          <div class="stats">
            {#each METRICS.filter((m) => m.key !== 'collaborators' && !(m.key === 'bridge' && hoverStats.bridge < 0.0005)) as m (m.key)}
              <span>{m.label}</span>
              <span>{m.format(hoverStats[m.key])} · <span class={{ top: hoverStats.rank[m.key] <= 10 }}>#{hoverStats.rank[m.key]}</span></span>
            {/each}
            <span class="of">
              of {stats.n.toLocaleString('en-US')} artists · in a cluster of {hoverStats.cluster.toLocaleString('en-US')}
            </span>
          </div>
        {/if}
        <div class="names">{hoverInfo.names.slice(0, 8).join(', ')}{hoverInfo.names.length > 8 ? ', …' : ''}</div>
        {#if hoverInfo.memberNames.length}
          <div class="member">Members: {hoverInfo.memberNames.join(', ')}</div>
        {/if}
        {#if hoverInfo.groups.length}
          <div class="member">Member of {hoverInfo.groups.join(', ')}</div>
        {/if}
      {:else}
        <strong>{hoverInfo.link.source.name} × {hoverInfo.link.target.name}</strong>
        {#each hoverInfo.songs.slice(0, 6) as s (s.id)}
          <div class="song">{s.title} <span>· {s.credit} · {year(s.t)} · peak #{s.peak}</span></div>
        {/each}
      {/if}
    </div>
  {/if}

  <footer bind:this={footerEl}>
    <div class="controls">
      <button class="play" onclick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
      <div class="group" role="group" aria-label="Play mode">
        <button aria-pressed={mode === 'grow'} onclick={() => (mode = 'grow')} title="Keep the start, advance the end">Grow</button>
        <button aria-pressed={mode === 'drift'} onclick={() => (mode = 'drift')} title="Slide a fixed-width window">Drift</button>
      </div>
      <div class="group" role="group" aria-label="Speed">
        {#each [0.5, 1, 2, 4] as s (s)}
          <button aria-pressed={speed === s} onclick={() => (speed = s)}>{s}×</button>
        {/each}
      </div>
      <button
        aria-pressed={showMembers}
        onclick={() => (showMembers = !showMembers)}
        title="Show dotted tethers between groups and their members (not collaborations)">Members</button
      >
      <button
        aria-pressed={showRankings}
        onclick={() => (showRankings = !showRankings)}
        title="Rank the era's artists by collaborators, shared songs, bridge and reach">Rankings</button
      >
      <div class="group" role="group" aria-label="Layout">
        <button
          aria-pressed={layoutMode === 'moving'}
          onclick={() => setLayoutMode('moving')}
          title="Artists move through the years as their collaborations form">Moving</button
        >
        <button
          aria-pressed={layoutMode === 'fixed'}
          onclick={() => setLayoutMode('fixed')}
          title="Every artist already in their final place">Fixed</button
        >
      </div>
      <button onclick={resetView}>Reset view</button>
      <button onclick={openAbout}>About</button>
      {#if opening && playing}<span class="opening">Press space to pause</span>{/if}
      <span class="hint">Drag to pan, scroll to zoom, click an artist to select</span>
    </div>
    {#if graph}
      <Timeline minYear={graph.minYear} maxYear={graph.maxYear} {hist} bind:start bind:end ontouch={pause} />
    {/if}
  </footer>

  <dialog
    bind:this={aboutEl}
    class="about"
    aria-labelledby="about-title"
    onclick={(e) => e.target === aboutEl && aboutEl.close()}
  >
    <button class="close" aria-label="Close" onclick={() => aboutEl?.close()}>×</button>
    <h2 id="about-title">About Hot 100 Constellations</h2>
    <p>
      Each star is an artist; a thread between two stars means they shared a billing on a song that reached the
      Billboard Hot 100 top {graph?.meta.topN ?? 20}. The date is the song's debut week. Groups and their members are
      joined by dotted tethers, which are not collaborations.
    </p>
    <p>
      Positions are computed in advance. In Moving, artists drift as collaborations form; Fixed shows everyone in
      their final place. The most charted artists of each decade are labelled larger, sometimes with a short name.
    </p>
    <p>
      Source: weekly Billboard Hot 100 charts{#if graph}, through {graph.meta.chartWeeksThrough}{/if}, compiled and
      checked by the author. Each credit was split into artists by two independent AI passes plus hand review.
    </p>
    <p>
      Spotted a wrong link? Open an issue at
      <a href="https://github.com/davidnmora/pop-music-social-network/issues" target="_blank" rel="noopener"
        >github.com/davidnmora/pop-music-social-network/issues</a
      >.
    </p>
  </dialog>
</main>

<style>
  main {
    position: relative;
    width: 100%;
    height: 100%;
  }
  canvas {
    position: absolute;
    inset: 0;
    display: block;
    cursor: grab;
  }
  canvas.pointer {
    cursor: pointer;
  }
  header {
    position: absolute;
    top: 16px;
    left: 20px;
    pointer-events: none;
  }
  header :global(.search) {
    pointer-events: auto;
  }
  h1 {
    margin: 0;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-weight: 400;
    font-size: 28px;
    letter-spacing: 0.01em;
  }
  .sub {
    margin: 2px 0 10px;
    color: var(--dim);
    font-size: 13px;
  }
  .year {
    position: absolute;
    right: 24px;
    top: 10px;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-size: 56px;
    color: rgba(243, 236, 220, 0.85);
    pointer-events: none;
    font-variant-numeric: tabular-nums;
  }
  .ticker {
    position: absolute;
    right: 24px;
    top: 86px;
    margin: 0;
    padding: 0;
    list-style: none;
    text-align: right;
    font-size: 13px;
    pointer-events: none;
  }
  .ticker li {
    animation: in 0.4s ease-out;
    opacity: 0.85;
  }
  .ticker li span {
    color: var(--dim);
  }
  @keyframes in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
  /* Left column: rankings above the between panel, sharing one height, each scrolling. */
  .left {
    position: absolute;
    left: 20px;
    top: 150px;
    max-height: calc(100% - 300px);
    width: 320px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    pointer-events: none;
  }
  .left > :global(aside) {
    flex: 0 1 auto;
    min-height: 0;
  }
  .between {
    overflow: auto;
    pointer-events: auto;
    padding: 10px 12px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 13px;
  }
  .between h2 {
    margin: 0 0 6px;
    font-size: 13px;
    color: var(--dim);
    font-weight: 500;
  }
  .between ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .between li {
    margin-bottom: 8px;
  }
  .detail {
    position: absolute;
    right: 24px;
    top: 200px;
    width: 320px;
    max-height: calc(100% - 330px);
    overflow: auto;
    padding: 10px 12px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 13px;
  }
  .detail h2 {
    margin: 0 24px 0 0;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-weight: 400;
    font-size: 20px;
  }
  .detail .billed,
  .detail .meta {
    color: var(--dim);
  }
  .detail .billed {
    font-size: 12px;
  }
  .detail .member {
    margin-top: 4px;
    color: rgb(150, 230, 215);
  }
  .detail table.stats {
    margin-top: 8px;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .detail .stats th {
    padding: 1px 12px 1px 0;
    font-weight: 400;
    text-align: left;
    color: var(--dim);
  }
  .detail .stats td {
    padding: 1px 0;
  }
  .detail .stats td.v {
    padding-right: 12px;
    text-align: right;
  }
  .detail .stats td.r {
    color: var(--dim);
  }
  .detail .cluster {
    margin-top: 4px;
    color: var(--dim);
  }
  .top,
  .detail .stats td.r.top {
    color: #ffe2a8;
  }
  .detail ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }
  .detail li {
    margin-bottom: 8px;
  }
  .detail .n {
    color: var(--dim);
    margin-left: 4px;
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
  button.link {
    border: none;
    background: none;
    padding: 0;
    color: #ffe2a8;
    text-align: left;
  }
  button.link:hover {
    background: none;
    text-decoration: underline;
  }
  .opening {
    color: var(--dim);
    font-size: 12px;
    animation: in 0.4s ease-out;
  }
  dialog.about {
    position: fixed;
    max-width: 520px;
    padding: 18px 22px;
    color: var(--ink);
    background: #0a0e1e;
    border: 1px solid var(--line);
    border-radius: 10px;
    font-size: 14px;
    line-height: 1.5;
  }
  dialog.about::backdrop {
    background: rgba(3, 4, 10, 0.7);
  }
  dialog.about h2 {
    margin: 0 24px 8px 0;
    font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    font-weight: 400;
    font-size: 22px;
  }
  dialog.about p {
    margin: 0 0 10px;
  }
  dialog.about a {
    color: #ffe2a8;
    overflow-wrap: anywhere;
  }
  .song span {
    color: var(--dim);
  }
  .tip {
    position: fixed;
    max-width: 340px;
    padding: 8px 10px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 13px;
    pointer-events: none;
    backdrop-filter: blur(6px);
  }
  .tip .meta,
  .tip .names {
    color: var(--dim);
  }
  .tip .stats {
    display: grid;
    grid-template-columns: auto auto;
    justify-content: start;
    column-gap: 10px;
    margin: 4px 0 2px;
    font-size: 12px;
    color: var(--dim);
    font-variant-numeric: tabular-nums;
  }
  .tip .stats .of {
    grid-column: 1 / -1;
  }
  .tip .member {
    margin-top: 4px;
    color: rgb(150, 230, 215);
  }
  footer {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 8px 20px 10px;
    background: linear-gradient(to top, rgba(3, 4, 10, 0.95), rgba(3, 4, 10, 0.6) 70%, transparent);
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 13px;
  }
  .play {
    width: 40px;
    height: 32px;
  }
  .group {
    display: flex;
    gap: 2px;
  }
  .hint {
    color: var(--dim);
    margin-left: auto;
  }
  /* Phones: smaller title and year, controls that wrap, panels across the width. */
  @media (max-width: 640px) {
    header {
      left: 12px;
      right: 12px;
      top: 10px;
    }
    h1 {
      font-size: 20px;
    }
    .sub {
      font-size: 11px;
      margin-bottom: 6px;
    }
    .year {
      top: 10px;
      right: 12px;
      font-size: 22px;
    }
    .ticker {
      display: none;
    }
    footer {
      padding: 6px 10px 8px;
    }
    .controls {
      flex-wrap: wrap;
      gap: 6px 8px;
    }
    .hint {
      display: none;
    }
    .detail,
    .left {
      left: 10px;
      right: 10px;
      width: auto;
      top: auto;
      bottom: 200px;
      max-height: 36%;
    }
    .left {
      max-height: 40%;
    }
    /* One panel at a time above the footer: the artist detail wins over rankings. */
    .left.detail-open {
      display: none;
    }
  }
</style>
