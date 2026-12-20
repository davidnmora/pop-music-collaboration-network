// One static layout of the whole graph (stage 2). Deterministic: d3-force seeds its own random source.
// Membership links (stage 3) pull gently, so members sit near their groups without counting as collaborations.
// Writes public/data/layout.json: { width, height, positions: { id: [x, y] } } in layout units.
import { readFileSync, writeFileSync } from 'node:fs';
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';

const here = new URL('../public/data/', import.meta.url);
const graph = JSON.parse(readFileSync(new URL('graph.json', here), 'utf8'));

const nodes = graph.nodes
  .map((n) => ({ id: n.id, deg: n.collaborators }))
  .sort((a, b) => (a.id < b.id ? -1 : 1));
const links = graph.links.map((l) => ({ source: l.source, target: l.target, w: l.songs.length }));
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

const sim = forceSimulation(nodes)
  .force('link', forceLink(links).id((d) => d.id).distance((l) => 18 + 4 / l.w).strength(0.7))
  .force('member', forceLink(members).id((d) => d.id).distance((m) => (m.bridge ? 30 : 40)).strength((m) => (m.bridge ? 0.5 : 0.08)))
  .force('charge', forceManyBody().strength((d) => -30 - 4 * Math.sqrt(d.deg)).distanceMax(400))
  .force('collide', forceCollide((d) => 3 + Math.sqrt(d.deg) * 1.5))
  .force('x', forceX(0).strength((d) => (d.comp > 50 ? 0.03 : 0.08)))
  .force('y', forceY(0).strength((d) => (d.comp > 50 ? 0.03 : 0.08)))
  .stop();
sim.tick(1500);

let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const n of nodes) {
  minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
  minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
}
const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
const positions = {};
for (const n of nodes) positions[n.id] = [Math.round((n.x - cx) * 10) / 10, Math.round((n.y - cy) * 10) / 10];
const out = { width: Math.ceil(maxX - minX), height: Math.ceil(maxY - minY), positions };
writeFileSync(new URL('layout.json', here), JSON.stringify(out));
console.log(`layout: ${nodes.length} nodes, ${out.width} x ${out.height}`);
