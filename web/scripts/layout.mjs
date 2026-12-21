// Layouts of the graph, all deterministic (d3-force seeds its own random source).
//
// 1. Fixed (stage 2): one layout of the whole graph, public/data/layout.json { width, height, positions }.
//    Membership links (stage 3) pull gently, so members sit near their groups without counting as collaborations.
// 2. Moving (stage 4): one keyframe per year boundary. Keyframe k holds positions for an era ending at years[k]:
//    every artist with a collaboration dated before it. Each starts from the previous keyframe, is pulled gently
//    toward the fixed layout and pays a penalty for moving. Written to public/data/layout.bin as Int16 pairs
//    (x, y times `scale`), keyframe-major, nodes in `order`; the index lives in layout.json under `keyframes`.
//    An artist's slots before its first keyframe repeat its first position, so the site can interpolate blindly.
import { readFileSync, writeFileSync } from 'node:fs';
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';

const here = new URL('../public/data/', import.meta.url);
const graph = JSON.parse(readFileSync(new URL('graph.json', here), 'utf8'));

const toYear = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return y + (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1));
};
const songT = new Map(graph.songs.map((s) => [s.id, toYear(s.debut)]));

const nodes = graph.nodes
  .map((n) => ({ id: n.id, deg: n.collaborators }))
  .sort((a, b) => (a.id < b.id ? -1 : 1));
const byId = new Map(nodes.map((n) => [n.id, n]));
const links = graph.links.map((l) => ({
  source: l.source,
  target: l.target,
  w: l.songs.length,
  first: Math.min(...l.songs.map((s) => songT.get(s))),
}));
const members = graph.membership.map((m) => ({ source: m.member, target: m.group }));

// Collaboration components alone: a tether that joins two of them pulls harder, so an island sits by its group.
const collabParent = new Map(nodes.map((n) => [n.id, n.id]));
const cfind = (x) => (collabParent.get(x) === x ? x : (collabParent.set(x, cfind(collabParent.get(x))), collabParent.get(x)));
for (const l of links) collabParent.set(cfind(l.source), cfind(l.target));
for (const m of members) m.bridge = cfind(m.source) !== cfind(m.target);

// Component sizes, so small islands are held near the main cluster instead of drifting away.
const parent = new Map(nodes.map((n) => [n.id, n.id]));
const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
for (const l of [...links, ...members]) parent.set(find(l.source), find(l.target));
const compSize = new Map();
for (const n of nodes) compSize.set(find(n.id), (compSize.get(find(n.id)) ?? 0) + 1);
for (const n of nodes) n.comp = compSize.get(find(n.id));

const linkDistance = (l) => 18 + 4 / l.w;
const memberDistance = (m) => (m.bridge ? 30 : 40);
const memberStrength = (m) => (m.bridge ? 0.5 : 0.08);
const charge = (d) => -30 - 4 * Math.sqrt(d.deg);
const radius = (d) => 3 + Math.sqrt(d.deg) * 1.5;
const centre = (d) => (d.comp > 50 ? 0.03 : 0.08);

// ---- 1. Fixed layout ----

const sim = forceSimulation(nodes)
  .force('link', forceLink(links.map((l) => ({ ...l }))).id((d) => d.id).distance(linkDistance).strength(0.7))
  .force('member', forceLink(members.map((m) => ({ ...m }))).id((d) => d.id).distance(memberDistance).strength(memberStrength))
  .force('charge', forceManyBody().strength(charge).distanceMax(400))
  .force('collide', forceCollide(radius))
  .force('x', forceX(0).strength(centre))
  .force('y', forceY(0).strength(centre))
  .stop();
sim.tick(1500);

let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const n of nodes) {
  minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
  minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
}
const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
const round = (v) => Math.round(v * 10) / 10;
const final = new Map(nodes.map((n) => [n.id, [round(n.x - cx), round(n.y - cy)]]));
const width = Math.ceil(maxX - minX);
const height = Math.ceil(maxY - minY);

// ---- 2. Yearly keyframes ----

// Strengths: the pull toward the fixed layout, and the penalty on moving from last year's place.
// A soft cap then limits any artist's move in one year to about CAP of the layout width; the rest carries over,
// so when two large clusters join they glide together over several years.
const TO_FINAL = Number(process.env.TO_FINAL ?? 0.2);
const STAY = Number(process.env.STAY ?? 0.25);
const CAP = Number(process.env.CAP ?? 0.03);
const TICKS = 160;

const firstYear = Math.floor(Math.min(...links.map((l) => l.first)));
const lastYear = Math.ceil(Math.max(...graph.links.flatMap((l) => l.songs.map((s) => songT.get(s)))) + 1e-6);
const years = [];
for (let y = firstYear; y <= lastYear; y++) years.push(y);

const order = nodes.map((n) => n.id);
const index = new Map(order.map((id, i) => [id, i]));
const N = order.length;
const K = years.length;
const SCALE = 10;
const frames = []; // per keyframe: Map id -> [x, y] for present nodes

const sortedLinks = [...links].sort((a, b) => a.first - b.first);
let prev = new Map();
let li = 0;
const presentLinks = [];
const adj = new Map();
for (const e of years) {
  while (li < sortedLinks.length && sortedLinks[li].first < e) {
    const l = sortedLinks[li++];
    presentLinks.push(l);
    for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push(b);
    }
  }
  const present = [...adj.keys()].sort();
  const pos = new Map();
  for (const id of present) if (prev.has(id)) pos.set(id, prev.get(id));

  // A new artist appears beside a collaborator already placed (in id order, repeated so chains of
  // newcomers follow each other); one with none appears near its final place.
  const fresh = present.filter((id) => !pos.has(id));
  let placedSome = true;
  while (placedSome) {
    placedSome = false;
    for (const id of fresh) {
      if (pos.has(id)) continue;
      const anchor = adj.get(id).filter((b) => pos.has(b)).sort()[0];
      if (anchor === undefined) continue;
      const [ax, ay] = pos.get(anchor);
      const [fx, fy] = final.get(id);
      const [gx, gy] = final.get(anchor);
      const d = Math.hypot(fx - gx, fy - gy) || 1;
      pos.set(id, [ax + ((fx - gx) / d) * 14, ay + ((fy - gy) / d) * 14]);
      placedSome = true;
    }
  }
  for (const id of fresh) if (!pos.has(id)) pos.set(id, final.get(id));

  const simNodes = present.map((id) => {
    const [x, y] = pos.get(id);
    const [fx, fy] = final.get(id);
    return { id, deg: byId.get(id).deg, comp: byId.get(id).comp, x, y, fx0: fx, fy0: fy, px: x, py: y, old: prev.has(id) };
  });
  const presentSet = new Set(present);
  const ls = presentLinks.map((l) => ({ ...l }));
  const ms = members.filter((m) => presentSet.has(m.source) && presentSet.has(m.target)).map((m) => ({ ...m }));
  const s = forceSimulation(simNodes)
    .force('link', forceLink(ls).id((d) => d.id).distance(linkDistance).strength(0.7))
    .force('member', forceLink(ms).id((d) => d.id).distance(memberDistance).strength(memberStrength))
    .force('charge', forceManyBody().strength(charge).distanceMax(400))
    .force('collide', forceCollide(radius))
    // The same centre pull as the fixed layout, so that layout is also where the last keyframe comes to rest.
    // (Final positions are re-centred on their bounding box, so the centre moves with them.)
    .force('x', forceX(-cx).strength(centre))
    .force('y', forceY(-cy).strength(centre))
    .force('final', (alpha) => {
      for (const n of simNodes) {
        n.vx += (n.fx0 - n.x) * TO_FINAL * alpha;
        n.vy += (n.fy0 - n.y) * TO_FINAL * alpha;
      }
    })
    .force('stay', (alpha) => {
      for (const n of simNodes) {
        if (!n.old) continue;
        n.vx += (n.px - n.x) * STAY * alpha;
        n.vy += (n.py - n.y) * STAY * alpha;
      }
    })
    .stop();
  s.tick(TICKS);
  const cap = CAP * width;
  for (const n of simNodes) {
    if (!n.old) continue;
    const dx = n.x - n.px, dy = n.y - n.py;
    const d = Math.hypot(dx, dy);
    if (d === 0) continue;
    const f = (cap * Math.tanh(d / cap)) / d;
    n.x = n.px + dx * f;
    n.y = n.py + dy * f;
  }
  prev = new Map(simNodes.map((n) => [n.id, [round(n.x), round(n.y)]]));
  frames.push(prev);
}

// Dense Int16 array; slots before an artist's first keyframe repeat its first position.
const buf = new Int16Array(K * N * 2);
const firstK = new Array(N).fill(-1);
for (let k = 0; k < K; k++) for (const [id, [x, y]] of frames[k]) {
  const i = index.get(id);
  if (firstK[i] < 0) firstK[i] = k;
  buf[(k * N + i) * 2] = Math.round(x * SCALE);
  buf[(k * N + i) * 2 + 1] = Math.round(y * SCALE);
}
for (let i = 0; i < N; i++) {
  const f = firstK[i] < 0 ? K - 1 : firstK[i];
  if (firstK[i] < 0) {
    const [x, y] = final.get(order[i]);
    buf[(f * N + i) * 2] = Math.round(x * SCALE);
    buf[(f * N + i) * 2 + 1] = Math.round(y * SCALE);
  }
  for (let k = 0; k < f; k++) {
    buf[(k * N + i) * 2] = buf[(f * N + i) * 2];
    buf[(k * N + i) * 2 + 1] = buf[(f * N + i) * 2 + 1];
  }
}

const positions = {};
for (const id of order) positions[id] = final.get(id);
const out = { width, height, positions, keyframes: { years, order, scale: SCALE, file: 'layout.bin' } };
writeFileSync(new URL('layout.json', here), JSON.stringify(out));
writeFileSync(new URL('layout.bin', here), Buffer.from(buf.buffer));
console.log(`layout: ${N} nodes, ${width} x ${height}; ${K} keyframes ${years[0]}–${years[K - 1]}`);
