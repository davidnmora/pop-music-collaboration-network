// Movement check for the yearly keyframes. For each year, how far artists present in both keyframes move, as a
// share of the layout's width. Targets (PLAN.md): in a typical year the median artist moves less than 1%,
// and 99% of artists move less than 5%. Also reports how far the last keyframe sits from the fixed layout.
// Exits non-zero if the typical (median) year misses a target. `--years` prints every year.
import { readFileSync } from 'node:fs';

const here = new URL('../public/data/', import.meta.url);
const layout = JSON.parse(readFileSync(new URL('layout.json', here), 'utf8'));
const { years, order, scale } = layout.keyframes;
const raw = readFileSync(new URL('layout.bin', here));
const buf = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const graph = JSON.parse(readFileSync(new URL('graph.json', here), 'utf8'));
const firstYear = new Map(graph.nodes.map((n) => [n.id, Number(n.firstCollab.slice(0, 4))]));
const N = order.length;
const W = layout.width;
const at = (k, i) => [buf[(k * N + i) * 2] / scale, buf[(k * N + i) * 2 + 1] / scale];
const q = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
};

const rows = [];
for (let k = 1; k < years.length; k++) {
  const moves = [];
  for (let i = 0; i < N; i++) {
    // Present in both keyframes: first collaboration before the earlier boundary.
    if (!(firstYear.get(order[i]) < years[k - 1])) continue;
    const [x0, y0] = at(k - 1, i);
    const [x1, y1] = at(k, i);
    moves.push(Math.hypot(x1 - x0, y1 - y0) / W);
  }
  if (moves.length < 5) continue;
  rows.push({ year: years[k - 1], n: moves.length, median: q(moves, 0.5), p99: q(moves, 0.99), max: Math.max(...moves) });
}

const pct = (v) => `${(v * 100).toFixed(2)}%`;
if (process.argv.includes('--years'))
  for (const r of rows) console.log(`${r.year}  n=${String(r.n).padStart(4)}  median ${pct(r.median)}  p99 ${pct(r.p99)}  max ${pct(r.max)}`);

const typMedian = q(rows.map((r) => r.median), 0.5);
const typP99 = q(rows.map((r) => r.p99), 0.5);
const badMedian = rows.filter((r) => r.median >= 0.01).map((r) => r.year);
const badP99 = rows.filter((r) => r.p99 >= 0.05).map((r) => r.year);
const last = years.length - 1;
const gap = order.map((id, i) => {
  const [x, y] = at(last, i);
  const [fx, fy] = layout.positions[id];
  return Math.hypot(x - fx, y - fy) / W;
});
console.log(`motion: ${rows.length} years; typical year median ${pct(typMedian)} (target < 1%), p99 ${pct(typP99)} (target < 5%)`);
console.log(`  years over target: median ${badMedian.length ? badMedian.join(' ') : 'none'}; p99 ${badP99.length ? badP99.join(' ') : 'none'}`);
console.log(`  worst year p99 ${pct(Math.max(...rows.map((r) => r.p99)))}; last keyframe to fixed layout: median ${pct(q(gap, 0.5))}, p99 ${pct(q(gap, 0.99))}`);
if (typMedian >= 0.01 || typP99 >= 0.05) process.exit(1);
