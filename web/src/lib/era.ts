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
  /** Earliest in-era song per visible node, for the arrival flare. */
  arrived: Map<GNode, number>;
  nodes: GNode[];
}

export function eraView(g: Graph, start: number, end: number): EraView {
  const links: GLink[] = [];
  const linkSongs = new Map<GLink, number>();
  const degree = new Map<GNode, number>();
  const arrived = new Map<GNode, number>();
  for (const l of g.links) {
    const n = countInRange(l.times, start, end);
    if (n === 0) continue;
    links.push(l);
    linkSongs.set(l, n);
    const firstIn = l.times.find((t) => t >= start)!;
    for (const node of [l.source, l.target]) {
      degree.set(node, (degree.get(node) ?? 0) + 1);
      const a = arrived.get(node);
      if (a === undefined || firstIn < a) arrived.set(node, firstIn);
    }
  }
  return { start, end, links, linkSongs, degree, arrived, nodes: [...degree.keys()] };
}

/** First in-era song date of a visible link. */
export function linkStartIn(l: GLink, start: number): number {
  return l.times.find((t) => t >= start) ?? l.first;
}

/** New collaborations (links by first song) per whole year, for the timeline histogram. */
export function histogram(g: Graph): number[] {
  const bins = new Array(g.maxYear - g.minYear).fill(0);
  for (const l of g.links) bins[Math.floor(l.first) - g.minYear]++;
  return bins;
}
