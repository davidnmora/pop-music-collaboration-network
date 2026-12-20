// Loads graph.json and layout.json and turns dates into fractional years.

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
  x: number;
  y: number;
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
  /** Quadratic curve control point, in layout units. */
  cx: number;
  cy: number;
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
}

export function toYear(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const start = Date.UTC(y, 0, 1);
  const end = Date.UTC(y + 1, 0, 1);
  return y + (Date.UTC(y, m - 1, d) - start) / (end - start);
}

export async function loadGraph(): Promise<Graph> {
  const [g, layout] = await Promise.all([
    fetch('data/graph.json').then((r) => r.json()),
    fetch('data/layout.json').then((r) => r.json()),
  ]);

  const songById = new Map<string, Song>();
  const songs: Song[] = g.songs.map((s: Omit<Song, 't'>) => {
    const song = { ...s, t: toYear(s.debut) };
    songById.set(song.id, song);
    return song;
  });

  const nodeById = new Map<string, GNode>();
  const nodes: GNode[] = g.nodes.map((n: GNode) => {
    const [x, y] = layout.positions[n.id] ?? [0, 0];
    const node: GNode = {
      ...n,
      x,
      y,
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
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const bend = 0.12;
    const link: GLink = {
      source,
      target,
      songs: ls,
      times: ls.map((s) => s.t),
      first: ls[0].t,
      cx: (source.x + target.x) / 2 - dy * bend,
      cy: (source.y + target.y) / 2 + dx * bend,
    };
    source.links.push(link);
    target.links.push(link);
    return link;
  });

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
  };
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
