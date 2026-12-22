// What is present in an era: links with a song dated in [start, end), and the artists they join.
import { countInRange, type GLink, type GNode, type Graph } from './data';

export interface EraView {
  start: number;
  end: number;
  links: GLink[];
  /** Songs in the era per visible link. */
  linkSongs: Map<GLink, number>;
  /** Collaborators within the era per visible node. */
  degree: Map<GNode, number>;
  /** When each visible node, and each visible link, came into view: its first in-era song, or -Infinity if it
   *  was already in view then (a sliding window that drops older songs is not an arrival). For bloom and flare. */
  arrived: Map<GNode, number>;
  linkArrived: Map<GLink, number>;
  nodes: GNode[];
}

/** Artists in the era's largest cluster (connected component). */
export function largestCluster(view: EraView): Set<GNode> {
  const adj = new Map<GNode, GNode[]>();
  for (const l of view.links) {
    if (!adj.has(l.source)) adj.set(l.source, []);
    if (!adj.has(l.target)) adj.set(l.target, []);
    adj.get(l.source)!.push(l.target);
    adj.get(l.target)!.push(l.source);
  }
  const seen = new Set<GNode>();
  let best: GNode[] = [];
  for (const n of adj.keys()) {
    if (seen.has(n)) continue;
    const comp = [n];
    seen.add(n);
    for (let i = 0; i < comp.length; i++)
      for (const m of adj.get(comp[i])!)
        if (!seen.has(m)) {
          seen.add(m);
          comp.push(m);
        }
    if (comp.length > best.length) best = comp;
  }
  return new Set(best);
}

export function eraView(g: Graph, start: number, end: number): EraView {
  const links: GLink[] = [];
  const linkSongs = new Map<GLink, number>();
  const degree = new Map<GNode, number>();
  const arrived = new Map<GNode, number>();
  const linkArrived = new Map<GLink, number>();
  for (const l of g.links) {
    const n = countInRange(l.times, start, end);
    if (n === 0) continue;
    links.push(l);
    linkSongs.set(l, n);
    linkArrived.set(l, arrival(l.times, start, end));
    for (const node of [l.source, l.target]) degree.set(node, (degree.get(node) ?? 0) + 1);
  }
  const nodes = [...degree.keys()];
  for (const node of nodes) arrived.set(node, arrival(node.times, start, end));
  return { start, end, links, linkSongs, degree, arrived, linkArrived, nodes };
}

/** First date in [start, end), unless a date within one window-width before it kept the item in view already. */
function arrival(times: number[], start: number, end: number): number {
  const a = times.find((t) => t >= start)!;
  return countInRange(times, Math.max(times[0], a - (end - start)), a) > 0 ? -Infinity : a;
}

/** New collaborations (links by first song) per whole year, for the timeline histogram. */
export function histogram(g: Graph): number[] {
  const bins = new Array(g.maxYear - g.minYear).fill(0);
  for (const l of g.links) bins[Math.floor(l.first) - g.minYear]++;
  return bins;
}
