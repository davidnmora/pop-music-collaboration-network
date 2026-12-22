// Network statistics for the artists present in one era: collaborators, shared songs, bridge, reach and eigenvector centrality.
import type { GNode } from './data';
import type { EraView } from './era';

export type Metric = 'collaborators' | 'songs' | 'bridge' | 'reach' | 'eigenvector';

export interface NodeStats {
  /** Distinct collaborators in the era (the graph's degree). */
  collaborators: number;
  /** Distinct collaborative songs in the era (song ids over the node's in-era links, songs with start <= t < end). */
  songs: number;
  /** Betweenness centrality, normalized to 0..1: the share of pairs of OTHER artists in the era (all pairs,
   *  (n-1)(n-2)/2, n = artists in the era) whose shortest path runs through this artist; pairs with several shortest
   *  paths count fractionally (Brandes). Unweighted. */
  bridge: number;
  /** Harmonic closeness, normalized 0..1: sum over other artists of 1/distance (0 if unreachable), divided by n-1. */
  reach: number;
  /** Eigenvector centrality, scaled so the top artist is 1: each score is proportional to the sum of the
   *  collaborators' scores (power iteration on A + I, unweighted). Artists outside the largest cluster tend toward 0. */
  eigenvector: number;
  /** Size of the connected cluster the artist is in. */
  cluster: number;
  /** 1-based rank per metric among artists in the era; ties share the best rank (1, 2, 2, 4). */
  rank: Record<Metric, number>;
}

export interface EraStats {
  byNode: Map<GNode, NodeStats>;
  /** Every artist in the era sorted best first per metric (ties: more collaborators, then more songs, then id ascending). */
  top: Record<Metric, GNode[]>;
  /** Artists in the era. */
  n: number;
  /** Number of connected clusters, and the size of the largest. */
  clusters: number;
  largest: number;
}

const KEYS: Metric[] = ['collaborators', 'songs', 'bridge', 'reach', 'eigenvector'];
const EPS = 1e-9;

export function eraStats(view: EraView): EraStats {
  const nodes = view.nodes;
  const n = nodes.length;
  const index = new Map<GNode, number>();
  nodes.forEach((node, i) => index.set(node, i));

  // Adjacency lists (CSR) from the era's links only.
  const m = view.links.length;
  const ea = new Int32Array(m);
  const eb = new Int32Array(m);
  const deg = new Int32Array(n);
  view.links.forEach((l, k) => {
    ea[k] = index.get(l.source)!;
    eb[k] = index.get(l.target)!;
    deg[ea[k]]++;
    deg[eb[k]]++;
  });
  const off = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
  const adj = new Int32Array(2 * m);
  const fill = off.slice(0, n);
  for (let k = 0; k < m; k++) {
    adj[fill[ea[k]]++] = eb[k];
    adj[fill[eb[k]]++] = ea[k];
  }

  // Distinct songs per artist, over their in-era links.
  const songSets: Set<string>[] = nodes.map(() => new Set());
  view.links.forEach((l, k) => {
    for (const s of l.songs) {
      if (s.t >= view.start && s.t < view.end) {
        songSets[ea[k]].add(s.id);
        songSets[eb[k]].add(s.id);
      }
    }
  });

  // One BFS per source feeds both Brandes betweenness and harmonic closeness.
  const dist = new Int32Array(n);
  const sigma = new Float64Array(n);
  const delta = new Float64Array(n);
  const order = new Int32Array(n);
  const between = new Float64Array(n);
  const harmonic = new Float64Array(n);
  const comp = new Int32Array(n).fill(-1);
  const compSize: number[] = [];
  for (let s = 0; s < n; s++) {
    dist.fill(-1);
    sigma.fill(0);
    delta.fill(0);
    dist[s] = 0;
    sigma[s] = 1;
    order[0] = s;
    let head = 0;
    let tail = 1;
    let sum = 0;
    while (head < tail) {
      const v = order[head++];
      if (v !== s) sum += 1 / dist[v];
      for (let e = off[v]; e < off[v + 1]; e++) {
        const w = adj[e];
        if (dist[w] < 0) {
          dist[w] = dist[v] + 1;
          order[tail++] = w;
        }
        if (dist[w] === dist[v] + 1) sigma[w] += sigma[v];
      }
    }
    harmonic[s] = sum;
    if (comp[s] < 0) {
      for (let i = 0; i < tail; i++) comp[order[i]] = compSize.length;
      compSize.push(tail);
    }
    for (let i = tail - 1; i > 0; i--) {
      const w = order[i];
      const c = (1 + delta[w]) / sigma[w];
      for (let e = off[w]; e < off[w + 1]; e++) {
        const v = adj[e];
        if (dist[v] === dist[w] - 1) delta[v] += sigma[v] * c;
      }
      between[w] += delta[w];
    }
  }

  // Each pair is counted from both ends, so betweenness is over (n-1)(n-2) rather than half that.
  const bNorm = n > 2 ? 1 / ((n - 1) * (n - 2)) : 0;
  const rNorm = n > 1 ? 1 / (n - 1) : 0;
  // Eigenvector centrality: power iteration on (A + I), L2-normalized, then scaled to max 1.
  let x: Float64Array = new Float64Array(n).fill(1);
  let y: Float64Array = new Float64Array(n);
  for (let it = 0; it < 300 && n > 0; it++) {
    let norm = 0;
    for (let v = 0; v < n; v++) {
      let sum = x[v];
      for (let e = off[v]; e < off[v + 1]; e++) sum += x[adj[e]];
      y[v] = sum;
      norm += sum * sum;
    }
    norm = Math.sqrt(norm) || 1;
    let change = 0;
    for (let v = 0; v < n; v++) {
      y[v] /= norm;
      change = Math.max(change, Math.abs(y[v] - x[v]));
    }
    [x, y] = [y, x];
    if (change < 1e-9) break;
  }
  let xMax = 0;
  for (let v = 0; v < n; v++) xMax = Math.max(xMax, x[v]);
  const eig = xMax > 0 ? 1 / xMax : 0;

  const byNode = new Map<GNode, NodeStats>();
  nodes.forEach((node, i) => {
    byNode.set(node, {
      collaborators: deg[i],
      songs: songSets[i].size,
      bridge: between[i] * bNorm,
      reach: harmonic[i] * rNorm,
      eigenvector: x[i] * eig,
      cluster: compSize[comp[i]],
      rank: { collaborators: 0, songs: 0, bridge: 0, reach: 0, eigenvector: 0 },
    });
  });

  const top = {} as Record<Metric, GNode[]>;
  for (const key of KEYS) {
    const sorted = [...nodes].sort((a, b) => {
      const sa = byNode.get(a)!;
      const sb = byNode.get(b)!;
      const d = sb[key] - sa[key];
      if (Math.abs(d) > EPS) return d;
      return (
        sb.collaborators - sa.collaborators || sb.songs - sa.songs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      );
    });
    let rank = 0;
    sorted.forEach((node, i) => {
      const st = byNode.get(node)!;
      if (i === 0 || Math.abs(byNode.get(sorted[i - 1])![key] - st[key]) > EPS) rank = i + 1;
      st.rank[key] = rank;
    });
    top[key] = sorted;
  }

  return { byNode, top, n, clusters: compSize.length, largest: compSize.reduce((a, b) => Math.max(a, b), 0) };
}

const count = (v: number) => String(Math.round(v));

/** `stat`: the exact graph-statistics name, shown in parentheses after a plain label; absent when the label is it. */
export const METRICS: { key: Metric; label: string; stat?: string; blurb: string; term: string; format: (v: number) => string }[] = [
  {
    key: 'collaborators',
    label: 'Distinct collaborators',
    blurb: 'The number of different artists they shared a billing with',
    term: 'Each collaborator counts once, however many songs they share',
    format: count,
  },
  {
    key: 'songs',
    label: 'Shared songs',
    blurb: 'Hits made with someone else',
    term: 'Distinct collaborative songs over all of this artist\'s links',
    format: count,
  },
  {
    key: 'bridge',
    label: 'Go-between',
    stat: 'betweenness centrality',
    blurb: 'How often the shortest chain of collaborations between two other artists runs through them',
    term: 'Betweenness centrality (normalized, unweighted): the share of shortest paths between pairs of other artists that pass through this one',
    format: (v) => (v < 0.0005 ? '0%' : `${(v * 100).toFixed(1)}%`),
  },
  {
    key: 'reach',
    label: 'Closeness',
    stat: 'harmonic closeness centrality',
    blurb: 'How few collaboration steps separate them from everyone else (0 to 100)',
    term: 'Harmonic closeness centrality (normalized): the mean of 1 / distance to every other artist in the era, unreachable artists counting 0',
    format: (v) => String(Math.round(v * 100)),
  },
  {
    key: 'eigenvector',
    label: 'Eigenvector centrality',
    blurb: 'Whether well-connected artists collaborate with them: high when their collaborators are themselves central',
    term: 'Eigenvector centrality (unweighted, scaled so the top artist is 100): each artist\'s score is proportional to the sum of their collaborators\' scores; artists outside the largest connected cluster score near 0',
    format: (v) => String(Math.round(v * 100)),
  },
];
