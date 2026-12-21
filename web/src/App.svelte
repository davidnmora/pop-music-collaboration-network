<script lang="ts">
  import { onMount, tick as nextTick } from 'svelte';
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
  } from './lib/data';
  import { eraView, histogram, type EraView } from './lib/era';
  import { Renderer, distToLink, drawRadius, type Box, type Transform } from './lib/renderer';
  import { loadFaceCredits, loadFaceIds, loadFaces, sourceParts, type FaceCredit, type FaceSet } from './lib/faces';
  import Timeline from './lib/Timeline.svelte';
  import Search from './lib/Search.svelte';
  import Rankings from './lib/Rankings.svelte';
  import { METRICS, eraStats, type EraStats, type Metric } from './lib/stats';
  import StoryCard from './lib/Story.svelte';
  import { STORIES, type Story, type StoryStep } from './lib/stories';
  import { EraTween, focusIds, stepTargets } from './lib/storyPlayer.svelte';

  let graph = $state.raw<Graph | null>(null);
  let start = $state(1958);
  let end = $state(2027);
  let playing = $state(false);
  let mode = $state<'grow' | 'drift'>('grow');
  let speed = $state(1);
  let showMembers = $state(true);
  /** Draw artists who have a photo as their head instead of a star. */
  let showFaces = $state(false);
  let faceSet = $state.raw<FaceSet | null>(null);
  let credits = $state.raw<FaceCredit[] | null>(null);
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
  /** Artists with a face cut-out, known without loading the images (tooltip, search). */
  let faceIds = $state.raw<Set<string> | null>(null);
  let optionsOpen = $state(false);
  let optionsEl = $state<HTMLElement>();
  let tipW = $state(0);
  let tipH = $state(0);
  /** The open story and its step (0-based); the step drives the era, highlights, camera and rankings. */
  let story = $state.raw<Story | null>(null);
  let stepIndex = $state(0);
  let chooserOpen = $state(false);
  let storyEl = $state<HTMLElement>();
  let footerH = $state(90);

  let canvas: HTMLCanvasElement;
  let headerEl = $state<HTMLElement>();
  let yearEl = $state<HTMLElement>();
  let footerEl = $state<HTMLElement>();
  let storyButton = $state<HTMLButtonElement>();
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
  const needStats = $derived(showRankings || !!hoverNode || selected.length === 1 || !!(story && story.steps[stepIndex].rank));
  function computeStats(v: EraView) {
    stats = eraStats(v);
    statsView = v;
    statsAt = performance.now();
  }
  $effect(() => {
    const v = view;
    if (!v || !needStats || v === statsView) return;
    const wait = playing || tween.kind ? STATS_MS - (performance.now() - statsAt) : 0;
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

  // A story step lights artists like a selection (without selecting them) and draws particular links brightest.
  // Until one of them is in the era, nothing is dimmed for it.
  const storyTargets = $derived(graph && story ? stepTargets(graph, story.steps[stepIndex]) : { nodes: [], links: [] });
  const storyNodes = $derived(view ? storyTargets.nodes.filter((n) => view.degree.has(n)) : []);
  const storyLinks = $derived(view ? storyTargets.links.filter((l) => view.linkSongs.has(l)) : []);
  const emphasis = $derived(new Set<GNode>([...storyNodes, ...storyLinks.flatMap((l) => [l.source, l.target])]));

  // Hovering lights the graph only after a short pause, and gently (see dimTarget), so passing the pointer over
  // stars on the way somewhere else does not flash the whole picture.
  let hoverFocus = $state.raw<GNode | null>(null);
  $effect(() => {
    const n = hoverNode;
    if (n === hoverFocus) return;
    const t = setTimeout(() => (hoverFocus = n), n ? (hoverFocus ? 120 : 220) : 300);
    return () => clearTimeout(t);
  });

  // What stays lit: selected artists and their in-era collaborators, or the hovered artist's, plus the story's.
  const focus = $derived(hoverFocus && !selected.includes(hoverFocus) ? [...selected, hoverFocus] : selected);
  const lit = $derived.by(() => {
    if (!view || (focus.length === 0 && emphasis.size === 0)) return null;
    const around = [...focus, ...storyNodes];
    const s = new Set<GNode>(around);
    for (const n of emphasis) s.add(n);
    for (const n of around) for (const l of n.links) if (view.linkSongs.has(l)) s.add(other(l, n));
    for (const n of around) for (const m of n.members) if (shownMembers.has(m)) s.add(m.member === n ? m.group : m.member);
    return s;
  });
  const strong = $derived.by(() => {
    if (!view || (focus.length === 0 && emphasis.size === 0)) return null;
    const s = new Set<GLink>(storyLinks);
    const f = new Set(focus);
    const between = selected.length >= 2;
    for (const n of focus)
      for (const l of n.links)
        if (view.linkSongs.has(l) && (!between || (f.has(l.source) && f.has(l.target)) || n === hoverFocus)) s.add(l);
    for (const n of storyNodes) for (const l of n.links) if (view.linkSongs.has(l)) s.add(l);
    return s;
  });
  const betweenLinks = $derived.by(() => {
    if (!view || selected.length < 2) return [];
    const f = new Set(selected);
    return view.links.filter((l) => f.has(l.source) && f.has(l.target));
  });

  // A selection or a story dims the rest fully; a hover alone, only half as much. The level eases in the draw loop.
  const dimTarget = $derived(lit === null ? 0 : selected.length || emphasis.size ? 1 : 0.5);
  let dimLevel = 0;
  let dimLit: Set<GNode> | null = null;
  let dimAt = 0;
  const DIM_TAU = 160;

  const wholeRange = $derived(!!graph && start <= graph.minYear && end >= graph.maxYear);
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

  // Faces load the first time they are switched on; images redraw as they arrive.
  $effect(() => {
    const g = graph;
    if (!g || !showFaces || faceSet) return;
    loadFaces(g, (set) => {
      faceSet = set;
      requestDraw();
    }).catch(() => {});
  });

  let frameRequested = false;
  function requestDraw() {
    if (frameRequested || !renderer || !view) return;
    frameRequested = true;
    requestAnimationFrame((now) => {
      frameRequested = false;
      if (!view || !graph) return;
      const gliding = placeNodes(graph, now);
      if (gliding) requestDraw();
      // Ease the dimming toward its target; keep the last lit set while fading back out.
      if (lit) dimLit = lit;
      const dt = dimAt ? Math.min(64, now - dimAt) : 16;
      dimLevel += (dimTarget - dimLevel) * (reducedMotion ? 1 : 1 - Math.exp(-dt / DIM_TAU));
      if (Math.abs(dimTarget - dimLevel) < 0.004) {
        dimLevel = dimTarget;
        dimAt = 0;
      } else {
        dimAt = now;
        requestDraw();
      }
      if (dimLevel === 0 && !lit) dimLit = null;
      renderer.draw({
        width,
        height,
        dpr: devicePixelRatio || 1,
        transform,
        view,
        lit: dimLit,
        dim: dimLevel,
        strong: lit ? strong : null,
        selected: new Set(selected),
        emphasis,
        hoverNode,
        hoverLink,
        members,
        avoid: [headerEl, yearEl, ...document.querySelectorAll('main > aside, main > .left > aside, main > .chooser')].filter(Boolean).map((el) => {
          const r = el!.getBoundingClientRect();
          return [r.left - 6, r.top - 6, r.right + 6, r.bottom + 6] as Box;
        }),
        bottomBand: footerEl ? footerEl.offsetHeight + 4 : 100,
        flare: (playing || tween.kind === 'play') && !reducedMotion,
        faces: showFaces && faceSet ? faceSet.images : null,
      });
    });
  }

  $effect(() => {
    // Redraw whenever anything drawn changes.
    void [view, lit, strong, dimTarget, emphasis, hoverNode, hoverLink, width, height, selected, playing, tween.kind, members, layoutMode, showFaces, faceSet];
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
    loadFaceIds()
      .then((ids) => (faceIds = ids))
      .catch(() => {});
    loadGraph().then((g) => {
      graph = g;
      start = g.minYear;
      end = g.maxYear;
      select(canvas).call(zoomBehavior.transform, fit(g));
      const hadState = readUrl(g);
      urlReady = true;
      const q = new URLSearchParams(location.search);
      const s = STORIES.find((x) => x.id === q.get('story'));
      if (s) {
        const n = Math.round(Number(q.get('step')));
        launchStory(s, Number.isFinite(n) ? Math.min(s.steps.length, Math.max(1, n)) - 1 : 0, 'direct');
      } else if (!hadState && !reducedMotion) {
        start = g.minYear;
        end = g.minYear + 1;
        mode = 'grow';
        speed = 4;
        opening = true;
        togglePlay();
      }
    });
    return () => {
      clearTimeout(urlTimer);
      tween.stop();
      cancelAnimationFrame(raf);
    };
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
    if (q.get('faces') === '1') showFaces = true;
    if (q.get('mode') === 'drift') mode = 'drift';
    const sp = Number(q.get('speed'));
    if (SPEEDS.includes(sp)) speed = sp;
    const rk = METRICS.find((m) => m.key === q.get('rank'));
    if (rk) {
      showRankings = true;
      rankMetric = rk.key;
    }
    return [...q.keys()].some((k) => ['from', 'to', 'a', 'layout', 'members', 'faces', 'mode', 'speed', 'rank', 'story'].includes(k));
  }

  let urlTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    if (!graph || !urlReady) return;
    const g = graph;
    const q = new URLSearchParams();
    // While a story is open its step implies the era, the selection and the ranking.
    if (story) {
      q.set('story', story.id);
      q.set('step', String(stepIndex + 1));
    } else {
      if (start > g.minYear) q.set('from', String(r1(start)));
      if (end < g.maxYear) q.set('to', String(r1(end)));
      if (selected.length) q.set('a', selected.map((n) => n.id).join(','));
      if (showRankings) q.set('rank', rankMetric);
    }
    if (layoutMode === 'fixed') q.set('layout', 'fixed');
    if (!showMembers) q.set('members', '0');
    if (showFaces) q.set('faces', '1');
    if (mode === 'drift') q.set('mode', 'drift');
    if (speed !== 1) q.set('speed', String(speed));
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
    const step = dt * speed;
    if (end + step >= graph.maxYear) {
      if (mode === 'drift') start = graph.maxYear - (end - start);
      end = graph.maxYear;
      playing = false;
    } else {
      end += step;
      if (mode === 'drift') start += step;
    }
    raf = requestAnimationFrame(tick);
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
    playing = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function pause() {
    playing = false;
    opening = false;
    cancelAnimationFrame(raf);
  }

  // Stories. Launching remembers the visitor's own state; exiting restores it (Finish ends on the whole era instead).
  const tween = new EraTween((s, e) => {
    start = s;
    end = e;
  });
  type Saved = {
    start: number;
    end: number;
    selected: GNode[];
    mode: 'grow' | 'drift';
    speed: number;
    showRankings: boolean;
    rankMetric: Metric;
    transform: Transform;
  };
  let saved: Saved | null = null;
  const phone = $derived(width <= 640);
  const storyStep = $derived(story ? story.steps[stepIndex] : null);
  const storyPlay = $derived<'running' | 'paused' | 'done' | null>(
    storyStep?.playFrom === undefined ? null : tween.kind === 'play' ? (tween.paused ? 'paused' : 'running') : 'done',
  );

  function openStories() {
    if (STORIES.length === 1) launchStory(STORIES[0]);
    else chooserOpen = !chooserOpen;
  }

  function launchStory(s: Story, at = 0, how: 'forward' | 'direct' = 'forward') {
    pause();
    chooserOpen = false;
    if (!story)
      saved = { start, end, selected, mode, speed, showRankings, rankMetric, transform: { ...transform } };
    selected = [];
    // The story card shows its own short ranking; the panel would cover the graph.
    showRankings = false;
    story = s;
    enterStep(at, how);
  }

  function enterStep(i: number, how: 'forward' | 'back' | 'direct' | 'replay') {
    if (!story || !graph) return;
    pause();
    tween.stop();
    stepIndex = i;
    const st = story.steps[i];
    const [s1, e1] = st.era;
    if (st.playFrom !== undefined) {
      if ((how === 'forward' || how === 'replay') && !reducedMotion)
        tween.run('play', [s1, Math.max(s1 + 0.01, st.playFrom)], [s1, e1], (st.seconds ?? 8) * 1000);
      else {
        start = s1;
        end = e1;
      }
    } else if (how !== 'direct' && !reducedMotion && (start !== s1 || end !== e1)) {
      tween.run('glide', [start, end], [s1, e1], GLIDE_MS);
    } else {
      start = s1;
      end = e1;
    }
    if (how !== 'replay') nextTick().then(() => story && storyCamera(st));
  }

  function nextStep() {
    if (!story) return;
    if (stepIndex < story.steps.length - 1) enterStep(stepIndex + 1, 'forward');
    else exitStory(true);
  }

  function prevStep() {
    if (story && stepIndex > 0) enterStep(stepIndex - 1, 'back');
  }

  /** Pause or resume the step's play; replay it once done. */
  function toggleStoryPlay() {
    if (!storyStep || storyStep.playFrom === undefined) return;
    if (tween.kind === 'play') {
      if (tween.paused) tween.resume();
      else tween.pause();
    } else enterStep(stepIndex, 'replay');
  }

  /** The visitor took the timeline or the play button: the step stops driving the era, the card stays. */
  function stopStoryMotion() {
    tween.stop();
  }

  function exitStory(finish = false) {
    if (!story || !graph) return;
    tween.stop();
    pause();
    story = null;
    const s = saved;
    saved = null;
    if (finish) {
      start = graph.minYear;
      end = graph.maxYear;
      showRankings = true;
      rankMetric = 'bridge';
      nextTick().then(() => storyCamera(null));
    } else if (s) {
      start = s.start;
      end = s.end;
      selected = s.selected;
      mode = s.mode;
      speed = s.speed;
      showRankings = s.showRankings;
      rankMetric = s.rankMetric;
      const t = zoomIdentity.translate(s.transform.x, s.transform.y).scale(s.transform.k);
      select(canvas).transition().duration(reducedMotion ? 0 : 700).call(zoomBehavior.transform, t);
    }
    nextTick().then(() => storyButton?.focus());
  }

  // Camera: fit the step's focus (or the whole graph) where it will be once the step settles, inside the part of the
  // screen no panel or card covers.
  let camPos: Float32Array | null = null;
  function storyCamera(st: StoryStep | null) {
    if (!graph) return;
    const g = graph;
    let box: Box | null = null;
    const ids = st ? focusIds(st) : null;
    const [e0, e1] = st ? st.era : [g.minYear, g.maxYear];
    const v = eraView(g, e0, e1);
    camPos ??= new Float32Array(g.layout.fixed.length);
    const pos = layoutMode === 'fixed' ? g.layout.fixed : positionsAt(g.layout, e1, camPos);
    // The focus artists and their collaborators; without a focus, everyone in the era.
    let set: Iterable<GNode> = v.nodes;
    if (ids) {
      const s = new Set<GNode>();
      for (const id of ids) {
        const n = g.nodeById.get(id);
        if (!n || !v.degree.has(n)) continue;
        s.add(n);
        for (const l of n.links) if (v.linkSongs.has(l)) s.add(other(l, n));
      }
      if (s.size) set = s;
    }
    for (const n of set) {
      const x = pos[n.index * 2];
      const y = pos[n.index * 2 + 1];
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
    }
    const whole = !ids;
    box ??= [-g.size.width / 2, -g.size.height / 2, g.size.width / 2, g.size.height / 2];
    // The free area, in screen px.
    const r = (el: Element | null | undefined) => el?.getBoundingClientRect();
    const head = r(headerEl);
    const yr = r(yearEl);
    const rank = r(document.querySelector('main > .left > aside'));
    const det = r(document.querySelector('main > aside.detail'));
    const card = r(storyEl);
    const foot = r(footerEl);
    const x0 = rank && !phone ? rank.right + 8 : 8;
    // On desktop the story card is a column on the right; on phones it lies across the bottom.
    const x1 = phone ? width - 8 : Math.min(det ? det.left - 8 : width - 8, card ? width - 20 - card.width - 8 : width - 8);
    const y0 = Math.max(head?.bottom ?? 0, phone ? 0 : (yr?.bottom ?? 0) - 20) + 8;
    // The card sits footer-height above the bottom; that height may not have reached it yet, so measure from the footer.
    const y1 = (foot?.top ?? height) - (card && phone ? card.height + 10 : 0) - 8;
    const m = whole ? 24 : Math.min(60, (x1 - x0) * 0.08 + 12);
    const bw = Math.max(1e-6, box[2] - box[0]);
    const bh = Math.max(1e-6, box[3] - box[1]);
    const k = Math.max(0.2, Math.min(4, (x1 - x0 - 2 * m) / bw, (y1 - y0 - 2 * m) / bh));
    const t = zoomIdentity
      .translate((x0 + x1) / 2 - (k * (box[0] + box[2])) / 2, (y0 + y1) / 2 - (k * (box[1] + box[3])) / 2)
      .scale(k);
    select(canvas).transition().duration(reducedMotion ? 0 : 900).call(zoomBehavior.transform, t);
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
    // Faces first: they sit on top. Like the draw order, a lit head beats a dimmed one and a bigger a smaller one.
    const faces = showFaces && faceSet ? faceSet.images : null;
    if (faces) {
      let hit: GNode | null = null;
      let hitKey = 0;
      for (const n of faces.keys()) {
        const deg = view.degree.get(n);
        if (deg === undefined) continue;
        const r = drawRadius(deg, transform.k, true);
        const key = r + (lit && !lit.has(n) ? 0 : 1e4);
        if (key > hitKey && Math.hypot(n.x * transform.k + transform.x - px, n.y * transform.k + transform.y - py) <= r) {
          hit = n;
          hitKey = key;
        }
      }
      if (hit) return { node: hit, link: null };
    }
    const near = tree.find(lx, ly, 30 / transform.k);
    if (near) {
      const r = drawRadius(view.degree.get(near)!, transform.k, !!faces?.has(near));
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
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    if (t instanceof HTMLElement && t.isContentEditable) return;
    if (optionsOpen && e.key === 'Escape') {
      optionsOpen = false;
      return;
    }
    if (chooserOpen && e.key === 'Escape') {
      chooserOpen = false;
      return;
    }
    if (story) {
      // The timeline's sliders keep their arrow keys.
      const slider = t instanceof Element && t.closest('[role="slider"]');
      if (e.key === 'Escape') exitStory();
      else if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !slider)) nextStep();
      else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !slider)) prevStep();
      else if (e.key === ' ') toggleStoryPlay();
      else return;
      e.preventDefault();
      return;
    }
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
    if (graph && !credits)
      loadFaceCredits(graph)
        .then((c) => (credits = c))
        .catch(() => {});
  }

  const year = (t: number) => Math.floor(t);
  const fmt = (v: number) => v.toLocaleString('en-US');
  const eraNote = $derived(wholeRange ? '' : ` in ${yearLabel}`);

  // The story step's short leaderboard: the top three by its measure.
  const storyRanking = $derived.by(() => {
    const key = storyStep?.rank;
    if (!key || !stats) return null;
    const m = METRICS.find((x) => x.key === key)!;
    const st = stats;
    return {
      label: m.label,
      term: m.term,
      rows: st.top[key].slice(0, 3).map((n) => ({ name: n.name, value: m.format(st.byNode.get(n)![key]) })),
    };
  });

  // Keep the tooltip on screen: flip it to the other side of the pointer when it would overflow.
  const tipPos = $derived.by(() => {
    let x = pointer.x + 14;
    let y = pointer.y + 14;
    if (x + tipW > width - 8) x = Math.max(8, pointer.x - 14 - tipW);
    if (y + tipH > height - 8) y = Math.max(8, Math.min(pointer.y - 14 - tipH, height - 8 - tipH));
    return { x, y };
  });

  // Close the options menu on a click outside it.
  $effect(() => {
    if (!optionsOpen) return;
    const away = (e: PointerEvent) => {
      if (optionsEl && !optionsEl.contains(e.target as Node)) optionsOpen = false;
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  });
  const hoverInfo = $derived.by(() => {
    if (!view) return null;
    if (hoverNode) {
      const ls = hoverNode.links.filter((l) => view.linkSongs.has(l));
      const collabs = ls
        .map((l) => other(l, hoverNode!))
        .sort((a, b) => (view.degree.get(b) ?? 0) - (view.degree.get(a) ?? 0) || a.name.localeCompare(b.name));
      const withFace = collabs.filter((n) => faceIds?.has(n.id));
      const names = collabs.filter((n) => !faceIds?.has(n.id)).map((n) => n.name);
      const ms = hoverNode.members.filter((m) => shownMembers.has(m));
      const groups = ms.filter((m) => m.member === hoverNode).map((m) => m.group.name);
      const memberNames = ms.filter((m) => m.group === hoverNode).map((m) => m.member.name);
      return { kind: 'node' as const, node: hoverNode, count: collabs.length, withFace, names, groups, memberNames };
    }
    if (hoverLink) {
      const songs = hoverLink.songs.filter((s) => s.t >= start && s.t < end);
      return { kind: 'link' as const, link: hoverLink, songs };
    }
    return null;
  });
</script>

{#snippet head(n: GNode, size: number)}
  <span class="head" style="--s:{size}px" aria-hidden="true"><img src="faces/{n.id}.webp" alt="" /></span>
{/snippet}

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
    <h1>Pop Star Collabs</h1>
    <p class="sub">
      Who shared a billing on a Billboard Top {graph?.meta.topN ?? 20} hit{#if view}: {fmt(view.nodes.length)} artists,
        {fmt(view.links.length)} collaborations{eraNote}{/if}
    </p>
    {#if graph && !story}
      <p class="story-line">
        Guided walk through:
        {#each STORIES as st, i (st.id)}{i ? ' · ' : ' '}<button class="story-link" onclick={() => launchStory(st)}>{st.title}</button>{/each}
      </p>
    {/if}
    {#if graph}
      <Search nodes={graph.nodes} faces={faceIds} bind:selected />
    {/if}
  </header>

  <div class="year" aria-live="polite" bind:this={yearEl}>{yearLabel}</div>

  {#if detail}
    <aside class="detail" aria-label="Artist details">
      <button class="close" aria-label="Close details" onclick={() => (selected = [])}>×</button>
      <div class="who">
        {#if faceIds?.has(detail.node.id)}{@render head(detail.node, 56)}{/if}
        <h2>{detail.node.name}</h2>
      </div>
      {#if detail.node.billedNames.filter((b) => b !== detail.node.name).length}
        <div class="billed">Also billed as {detail.node.billedNames.filter((b) => b !== detail.node.name).join(', ')}</div>
      {/if}
      <div class="meta">
        {detail.collabs.length} collaborator{detail.collabs.length === 1 ? '' : 's'} · {detail.songCount} song{detail.songCount === 1 ? '' : 's'}{eraNote}
      </div>
      {#if detailStats && stats}
        <table class="stats">
          <tbody>
            {#each METRICS as m (m.key)}
              <tr title="{m.blurb}. {m.term}.">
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
    <div class="tip" style="left:{tipPos.x}px;top:{tipPos.y}px" bind:offsetWidth={tipW} bind:offsetHeight={tipH}>
      {#if hoverInfo.kind === 'node'}
        <div class="who">
          {#if faceIds?.has(hoverInfo.node.id)}{@render head(hoverInfo.node, 40)}{/if}
          <strong>{hoverInfo.node.name}</strong>
        </div>
        <div class="count">
          <strong>{hoverInfo.count} collaborator{hoverInfo.count === 1 ? '' : 's'}</strong><span class="when">{eraNote}</span>
        </div>
        {#if hoverStats && stats}
          <div class="rankline">
            <span class={{ top: hoverStats.rank.collaborators <= 10 }}>#{hoverStats.rank.collaborators}</span> for most
            collaborators, of {fmt(stats.n)} artists
          </div>
          <div class="stats">
            {#each METRICS.filter((m) => m.key !== 'collaborators' && !(m.key === 'bridge' && hoverStats.bridge < 0.0005)) as m (m.key)}
              <span title={m.term}>{m.label}</span>
              <span class="v">{m.format(hoverStats[m.key])}</span>
              <span>rank <span class={{ top: hoverStats.rank[m.key] <= 10 }}>#{hoverStats.rank[m.key]}</span></span>
            {/each}
            <span class="of">In a cluster of {fmt(hoverStats.cluster)} connected artists</span>
          </div>
        {/if}
        {#if hoverInfo.withFace.length}
          <div class="faces">
            {#each hoverInfo.withFace as n (n.id)}
              <span class="face" title={n.name}>{@render head(n, 30)}<span>{n.short || n.name}</span></span>
            {/each}
          </div>
        {/if}
        {#if hoverInfo.names.length}
          <div class="names">{hoverInfo.withFace.length ? 'And ' : ''}{hoverInfo.names.join(', ')}</div>
        {/if}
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

  {#if story}
    <StoryCard
      {story}
      index={stepIndex}
      play={storyPlay}
      ranking={storyRanking}
      left={phone ? 10 : showRankings ? 352 : 20}
      right={phone ? 10 : 20}
      bottom={footerH + 10}
      bind:el={storyEl}
      onnext={nextStep}
      onback={prevStep}
      onplay={toggleStoryPlay}
      onexit={() => exitStory()}
    />
  {/if}

  {#if chooserOpen}
    <ul class="chooser" aria-label="Stories" style="bottom:{footerH + 10}px">
      {#each STORIES as s (s.id)}
        <li>
          <button onclick={() => launchStory(s)}>
            <strong>{s.title}</strong>
            <span>{s.blurb}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <footer bind:this={footerEl} bind:offsetHeight={footerH}>
    <div class="controls">
      <div class="player" role="group" aria-label="Play through time">
        <button
          class={['play', { on: playing }]}
          onclick={() => {
            stopStoryMotion();
            togglePlay();
          }}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play (space)"><span class="icon" aria-hidden="true">{playing ? '❚❚' : '▶'}</span>{playing ? 'Pause' : 'Play'}</button
        >
        <div class="group" role="group" aria-label="Play mode">
          <button
            aria-pressed={mode === 'grow'}
            onclick={() => (mode = 'grow')}
            title="Keep the start year and add the years one after another, up to today">Play thru all</button
          >
          <button
            aria-pressed={mode === 'drift'}
            onclick={() => (mode = 'drift')}
            title="Keep the window's width and slide it forward through the years">Slide time window</button
          >
        </div>
        <div class="group" role="group" aria-label="Speed">
          {#each SPEEDS as sp (sp)}
            <button aria-pressed={speed === sp} onclick={() => (speed = sp)} title="{sp} years per second">{sp}×</button>
          {/each}
        </div>
      </div>
      <button
        aria-pressed={showRankings}
        onclick={() => (showRankings = !showRankings)}
        title="Rank the era's artists by collaborators, shared songs, go-between and closeness">Rankings</button
      >
      <button
        bind:this={storyButton}
        aria-pressed={!!story}
        aria-haspopup={STORIES.length > 1 ? 'true' : undefined}
        aria-expanded={STORIES.length > 1 ? chooserOpen : undefined}
        onclick={() => (story ? exitStory() : openStories())}
        title={story ? 'Exit the story' : 'A guided walk through the graph'}>Story</button
      >
      <button onclick={resetView}>Reset view</button>
      <div class="options" bind:this={optionsEl}>
        <button aria-expanded={optionsOpen} aria-controls="options-menu" onclick={() => (optionsOpen = !optionsOpen)}
          >Options ▾</button
        >
        {#if optionsOpen}
          <div class="menu" id="options-menu" role="group" aria-label="Options">
            <label class="check">
              <input type="checkbox" bind:checked={showMembers} />
              <span>
                Draw group membership links
                <small>Dotted lines from a group to its members. They are not collaborations.</small>
              </span>
            </label>
            <label class="check">
              <input type="checkbox" bind:checked={showFaces} />
              <span>
                Faces
                <small>Show a photo in place of the star for the {faceIds ? faceIds.size : 'hundred or so'} artists who have one.</small>
              </span>
            </label>
            <fieldset>
              <legend>Layout</legend>
              <label class="check">
                <input type="radio" name="layout" checked={layoutMode === 'moving'} onchange={() => setLayoutMode('moving')} />
                <span>
                  Moving
                  <small>Artists drift into place as their collaborations form, so each era shows the network as it
                    stood then.</small>
                </span>
              </label>
              <label class="check">
                <input type="radio" name="layout" checked={layoutMode === 'fixed'} onchange={() => setLayoutMode('fixed')} />
                <span>
                  Fixed
                  <small>Every artist stays in their final place, so the same spot means the same artist in every
                    era.</small>
                </span>
              </label>
            </fieldset>
            <button
              class="about-btn"
              onclick={() => {
                optionsOpen = false;
                openAbout();
              }}>About this map</button
            >
          </div>
        {/if}
      </div>
      {#if opening && playing}<span class="opening">Press space to pause</span>{/if}
      <span class="hint">Drag to pan, scroll to zoom, click an artist to select</span>
    </div>
    {#if graph}
      <Timeline
        minYear={graph.minYear}
        maxYear={graph.maxYear}
        {hist}
        bind:start
        bind:end
        ontouch={() => {
          pause();
          stopStoryMotion();
        }}
      />
    {/if}
  </footer>

  <dialog
    bind:this={aboutEl}
    class="about"
    aria-labelledby="about-title"
    onclick={(e) => e.target === aboutEl && aboutEl.close()}
  >
    <button class="close" aria-label="Close" onclick={() => aboutEl?.close()}>×</button>
    <h2 id="about-title">About Pop Star Collabs</h2>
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
      With Faces on, about a hundred artists appear as photo cut-outs, toned to one grey so the
      mix of colour and black-and-white sources reads evenly. The photos come from Wikimedia Commons and other
      sources under the licenses below.
    </p>
    <details class="credits">
      <summary>Photo credits</summary>
      {#if credits}
        <ul>
          {#each credits as c (c.id)}
            <li>
              <strong>{c.name}</strong>: {c.author}, {c.license}.
              {#each sourceParts(c.url) as part, i (i)}{#if part.href}<a href={part.href} target="_blank" rel="noopener"
                    >{part.text}</a
                  >{:else}{part.text}{/if}{/each}
            </li>
          {/each}
        </ul>
      {:else}
        <p>Loading…</p>
      {/if}
    </details>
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
  .story-line {
    margin: -6px 0 10px;
    color: var(--dim);
    font-size: 13px;
    pointer-events: auto;
  }
  .story-link {
    padding: 2px 0;
    border: none;
    background: none;
    color: #ffe2a8;
    font-size: 13px;
  }
  .story-link:hover {
    background: none;
    opacity: 1;
    text-decoration: underline;
  }
  .story-link:focus-visible,
  .chooser button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .chooser {
    position: absolute;
    left: 20px;
    width: min(420px, calc(100% - 40px));
    margin: 0;
    padding: 6px;
    list-style: none;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .chooser button {
    display: block;
    width: 100%;
    border: none;
    background: none;
    text-align: left;
    padding: 6px 8px;
  }
  .chooser button:hover {
    background: rgba(255, 255, 255, 0.06);
  }
  .chooser span {
    display: block;
    color: var(--dim);
    font-size: 12px;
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
    max-height: calc(100dvh - 40px);
    overflow: auto;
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
  dialog.about .credits {
    margin: 0 0 10px;
  }
  dialog.about summary {
    cursor: pointer;
    color: var(--dim);
  }
  dialog.about .credits ul {
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
    font-size: 12px;
    line-height: 1.4;
  }
  dialog.about .credits li {
    margin-bottom: 5px;
    overflow-wrap: anywhere;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  /* A head cut-out: the image is 1 / 0.3 face widths; show about twice the face box, centred on the head. */
  .head {
    position: relative;
    flex: none;
    width: var(--s);
    height: var(--s);
    overflow: hidden;
  }
  .head img {
    position: absolute;
    width: calc(var(--s) * 2);
    height: calc(var(--s) * 2);
    left: calc(var(--s) * -0.5);
    top: calc(var(--s) * (0.5 - 0.43 * 2));
    filter: grayscale(1) contrast(1.1);
  }
  .song span {
    color: var(--dim);
  }
  .tip {
    position: fixed;
    width: max-content;
    max-width: 380px;
    padding: 8px 10px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 13px;
    pointer-events: none;
    backdrop-filter: blur(6px);
  }
  .tip .who strong {
    font-size: 15px;
  }
  .tip .count {
    margin-top: 2px;
  }
  .tip .count strong {
    color: #ffd88a;
    font-size: 17px;
    font-weight: 600;
  }
  .tip .count .when,
  .tip .rankline,
  .tip .names {
    color: var(--dim);
  }
  .tip .rankline {
    font-size: 12px;
  }
  .tip .stats {
    display: grid;
    grid-template-columns: auto auto auto;
    justify-content: start;
    column-gap: 10px;
    margin: 6px 0 4px;
    font-size: 12px;
    color: var(--dim);
    font-variant-numeric: tabular-nums;
  }
  .tip .stats .v {
    color: var(--ink);
    text-align: right;
  }
  .tip .stats .of {
    grid-column: 1 / -1;
  }
  .tip .faces {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    margin: 6px 0 4px;
  }
  .tip .face {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 44px;
    font-size: 10px;
    color: var(--dim);
    text-align: center;
    line-height: 1.15;
    overflow: hidden;
  }
  .tip .face > span:last-child {
    max-width: 44px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tip .head {
    border-radius: 50%;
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
  .player {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 10px 4px 4px;
    border: 1px solid rgba(243, 196, 107, 0.3);
    border-radius: 26px;
    background: rgba(243, 196, 107, 0.06);
  }
  .play {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 20px 0 16px;
    border: none;
    border-radius: 22px;
    background: #f3c46b;
    color: #1a1305;
    font-size: 16px;
    font-weight: 700;
    box-shadow: 0 0 18px rgba(243, 196, 107, 0.35);
  }
  .play:hover {
    background: #ffd88a;
  }
  .play.on {
    background: rgba(243, 196, 107, 0.25);
    color: #ffe2a8;
    box-shadow: none;
  }
  .play .icon {
    font-size: 15px;
    width: 1em;
    text-align: center;
  }
  .play:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
  .group {
    display: flex;
    gap: 2px;
  }
  .options {
    position: relative;
  }
  .options .menu {
    position: absolute;
    bottom: calc(100% + 8px);
    left: 0;
    width: 320px;
    padding: 10px 12px;
    background: #0a0e1e;
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.6);
    z-index: 5;
  }
  .check {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin-bottom: 8px;
    cursor: pointer;
  }
  .check input {
    margin-top: 2px;
    accent-color: #f3c46b;
  }
  .check small {
    display: block;
    color: var(--dim);
    font-size: 12px;
    line-height: 1.35;
  }
  .options fieldset {
    margin: 0 0 8px;
    padding: 0;
    border: none;
  }
  .options legend {
    margin-bottom: 4px;
    color: var(--dim);
    font-size: 12px;
  }
  .about-btn {
    width: 100%;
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
    .story-line {
      margin: -4px 0 6px;
      font-size: 12px;
    }
    .story-link {
      font-size: 12px;
    }
    .year {
      top: 10px;
      right: 12px;
      font-size: 22px;
    }
    footer {
      padding: 6px 10px 8px;
    }
    .controls {
      flex-wrap: wrap;
      gap: 6px 8px;
    }
    .player {
      flex-wrap: wrap;
      border-radius: 12px;
    }
    .play {
      height: 40px;
    }
    .options .menu {
      position: fixed;
      left: 10px;
      right: 10px;
      bottom: 150px;
      width: auto;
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
