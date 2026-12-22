// Loads graph.json, layout.json and the yearly keyframes (layout.bin), and turns dates into fractional years.

export type Role = 'lead' | 'co-lead' | 'featured' | 'own band' | 'backing act' | 'producer/DJ';

export interface Song {
  id: string;
  title: string;
  credit: string;
  debut: string;
  firstTopN: string;
  peak: number;
  weeks: number;
  weeksTopN: number;
  artists: { id: string; role: Role; billed: string }[];
  /** Debut as a fractional year: the date a link counts from. */
  t: number;
}

export interface GNode {
  id: string;
  name: string;
  billedNames: string[];
  type: string;
  gender: string;
  firstCollab: string;
  lastCollab: string;
  collaborators: number;
  collabSongs: number;
  /** Debut dates of all the artist's Top N hits, solo ones included, ascending. */
  hits: string[];
  /** The same as fractional years, for counting within an era. */
  hitTimes: number[];
  /** Popularity on the whole Hot 100: sum of (101 - position) over every chart week of the artist's Top N songs. */
  points: number;
  /** Short, instantly recognisable label for a major artist ("Elvis", "MJ"), or "". */
  short: string;
  /** The year the artist's chart points centre on; anchors are spread across decades by it. */
  chartYear: number | null;
  /** Current position in layout units: set each frame by `applyPositions`. */
  x: number;
  y: number;
  /** Slot in the keyframe arrays. */
  index: number;
  /** Dates of all this artist's collaborative songs, ascending. */
  times: number[];
  links: GLink[];
  /** Membership links where this artist is the member or the group. */
  members: GMember[];
  /** Lower-cased names for search. */
  search: string;
}

export interface GLink {
  source: GNode;
  target: GNode;
  songs: Song[];
  /** Song dates, ascending. */
  times: number[];
  first: number;
}

/** A member of a group: drawn as a faint tether, never counted as a collaboration. */
export interface GMember {
  member: GNode;
  group: GNode;
  start?: number;
  end?: number;
}

export interface Graph {
  nodes: GNode[];
  links: GLink[];
  membership: GMember[];
  songs: Song[];
  nodeById: Map<string, GNode>;
  minYear: number;
  maxYear: number;
  meta: { topN: number; chartWeeksThrough: string };
  size: { width: number; height: number };
  layout: Layout;
}

/** Positions over time. `fixed` is where every artist ends up; keyframe k holds positions for an era ending at
 *  `years[k]`. Both are flat [x0, y0, x1, y1, ...] by node index. */
export interface Layout {
  fixed: Float32Array;
  years: number[];
  keyframes: Float32Array[];
}

export function toYear(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const start = Date.UTC(y, 0, 1);
  const end = Date.UTC(y + 1, 0, 1);
  return y + (Date.UTC(y, m - 1, d) - start) / (end - start);
}

export async function loadGraph(): Promise<Graph> {
  const [g, layout, bin] = await Promise.all([
    fetch('data/graph.json').then((r) => r.json()),
    fetch('data/layout.json').then((r) => r.json()),
    fetch('data/layout.bin').then((r) => r.arrayBuffer()),
  ]);
  const kf = layout.keyframes as { years: number[]; order: string[]; scale: number };
  const slot = new Map(kf.order.map((id, i) => [id, i]));
  const N = kf.order.length;
  const raw = new Int16Array(bin);
  const keyframes = kf.years.map((_, k) => {
    const a = new Float32Array(N * 2);
    for (let j = 0; j < N * 2; j++) a[j] = raw[k * N * 2 + j] / kf.scale;
    return a;
  });
  const fixed = new Float32Array(N * 2);
  for (const [id, i] of slot) {
    const [x, y] = layout.positions[id];
    fixed[i * 2] = x;
    fixed[i * 2 + 1] = y;
  }

  const songById = new Map<string, Song>();
  const songs: Song[] = g.songs.map((s: Omit<Song, 't'>) => {
    const song = { ...s, t: toYear(s.debut) };
    songById.set(song.id, song);
    return song;
  });

  const nodeById = new Map<string, GNode>();
  const nodes: GNode[] = g.nodes.map((n: GNode) => {
    const index = slot.get(n.id)!;
    const node: GNode = {
      ...n,
      x: fixed[index * 2],
      y: fixed[index * 2 + 1],
      index,
      times: [],
      hitTimes: n.hits.map(toYear),
      links: [],
      members: [],
      search: [n.name, ...n.billedNames].join(' | ').toLowerCase(),
    };
    nodeById.set(n.id, node);
    return node;
  });

  const links: GLink[] = g.links.map((l: { source: string; target: string; songs: string[] }) => {
    const source = nodeById.get(l.source)!;
    const target = nodeById.get(l.target)!;
    const ls = l.songs.map((id) => songById.get(id)!).sort((a, b) => a.t - b.t);
    const link: GLink = { source, target, songs: ls, times: ls.map((s) => s.t), first: ls[0].t };
    source.links.push(link);
    target.links.push(link);
    return link;
  });
  for (const n of nodes) n.times = [...new Set(n.links.flatMap((l) => l.times))].sort((a, b) => a - b);

  const membership: GMember[] = (g.membership ?? []).map(
    (m: { member: string; group: string; start?: number; end?: number }) => {
      const gm: GMember = { ...m, member: nodeById.get(m.member)!, group: nodeById.get(m.group)! };
      gm.member.members.push(gm);
      gm.group.members.push(gm);
      return gm;
    },
  );

  const times = links.map((l) => l.first);
  return {
    nodes,
    links,
    membership,
    songs,
    nodeById,
    minYear: Math.floor(Math.min(...times)),
    maxYear: Math.ceil(Math.max(...links.map((l) => l.times[l.times.length - 1])) + 1e-6),
    meta: g.meta,
    size: { width: layout.width, height: layout.height },
    layout: { fixed, years: kf.years, keyframes },
  };
}

/** Positions for an era ending at `t`, on a Catmull-Rom curve through the yearly keyframes. */
export function positionsAt(layout: Layout, t: number, out: Float32Array): Float32Array {
  const { years, keyframes } = layout;
  const K = years.length;
  const u = Math.max(0, Math.min(K - 1, t - years[0]));
  const k = Math.min(K - 2, Math.floor(u));
  const f = u - k;
  const p0 = keyframes[Math.max(0, k - 1)];
  const p1 = keyframes[k];
  const p2 = keyframes[k + 1];
  const p3 = keyframes[Math.min(K - 1, k + 2)];
  const f2 = f * f;
  const f3 = f2 * f;
  const a = -0.5 * f3 + f2 - 0.5 * f;
  const b = 1.5 * f3 - 2.5 * f2 + 1;
  const c = -1.5 * f3 + 2 * f2 + 0.5 * f;
  const d = 0.5 * f3 - 0.5 * f2;
  for (let j = 0; j < out.length; j++) out[j] = a * p0[j] + b * p1[j] + c * p2[j] + d * p3[j];
  return out;
}

/** Set every node's x, y from a flat position array, blended with `from` by `mix` (0 = from, 1 = to). */
export function applyPositions(nodes: GNode[], to: Float32Array, from?: Float32Array, mix = 1): void {
  for (const n of nodes) {
    const i = n.index * 2;
    if (from && mix < 1) {
      n.x = from[i] + (to[i] - from[i]) * mix;
      n.y = from[i + 1] + (to[i + 1] - from[i + 1]) * mix;
    } else {
      n.x = to[i];
      n.y = to[i + 1];
    }
  }
}

/** Quadratic curve control point of a link, from its artists' current positions. */
export function controlPoint(l: GLink): [number, number] {
  const bend = 0.12;
  const dx = l.target.x - l.source.x;
  const dy = l.target.y - l.source.y;
  return [(l.source.x + l.target.x) / 2 - dy * bend, (l.source.y + l.target.y) / 2 + dx * bend];
}

/** Number of values in sorted `arr` within [lo, hi). */
export function countInRange(arr: number[], lo: number, hi: number): number {
  return lowerBound(arr, hi) - lowerBound(arr, lo);
}

function lowerBound(arr: number[], v: number): number {
  let a = 0;
  let b = arr.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (arr[m] < v) a = m + 1;
    else b = m;
  }
  return a;
}

export function other(link: GLink, node: GNode): GNode {
  return link.source === node ? link.target : link.source;
}
