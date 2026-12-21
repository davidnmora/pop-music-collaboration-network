// Canvas 2D renderer. Everything it needs arrives in one FrameState, so another renderer
// (WebGL, say) can replace it behind the same draw() call.
import { controlPoint, type GLink, type GMember, type GNode } from './data';
import type { EraView } from './era';

export interface Transform {
  k: number;
  x: number;
  y: number;
}

export interface FrameState {
  width: number;
  height: number;
  dpr: number;
  transform: Transform;
  view: EraView;
  /** Nodes kept bright; null means everything is lit. */
  lit: Set<GNode> | null;
  /** Links drawn brightest (between selected artists, or around the hovered one). */
  strong: Set<GLink> | null;
  selected: Set<GNode>;
  hoverNode: GNode | null;
  hoverLink: GLink | null;
  /** Membership tethers to draw (both artists present in the era), or empty when switched off. */
  members: GMember[];
  /** Flare new arrivals, bloom stars in and draw threads in (during play, unless the visitor asks for less motion). */
  flare: boolean;
}

const FLARE_YEARS = 1.2;
/** A star grows to full size, and a thread draws itself across, over this many years of era time. */
const BLOOM_YEARS = 0.3;

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

export function nodeRadius(deg: number, k: number): number {
  return (1.4 + Math.sqrt(deg) * 1.15) * Math.pow(k, 0.45);
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private glow: HTMLCanvasElement;
  private sky: HTMLCanvasElement | null = null;
  private skyKey = '';

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.glow = makeGlow();
  }

  draw(f: FrameState): void {
    const { ctx, canvas } = this;
    const w = Math.round(f.width * f.dpr);
    const h = Math.round(f.height * f.dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.skyFor(w, h), 0, 0);

    const { k, x: tx, y: ty } = f.transform;
    const sx = (x: number) => x * k + tx;
    const sy = (y: number) => y * k + ty;
    const { view } = f;
    const end = view.end;

    // Links: threads of light.
    ctx.globalCompositeOperation = 'lighter';
    ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
    ctx.lineCap = 'round';
    for (const l of view.links) {
      const n = view.linkSongs.get(l)!;
      let a = 0.16 + 0.1 * Math.log2(1 + n);
      let width = 0.7 + 0.25 * Math.log2(1 + n);
      const age = end - view.linkArrived.get(l)!;
      if (age < FLARE_YEARS && f.flare) {
        const flare = 1 - age / FLARE_YEARS;
        a += 0.6 * flare;
        width += 1.2 * flare;
      }
      const isStrong = f.strong?.has(l) ?? false;
      if (f.lit && !isStrong && !(f.lit.has(l.source) && f.lit.has(l.target))) a *= 0.15;
      if (isStrong) {
        a = Math.max(a, 0.75);
        width += 0.6;
      }
      if (l === f.hoverLink) {
        a = 1;
        width += 1;
      }
      ctx.strokeStyle = isStrong || l === f.hoverLink ? `rgba(255,214,140,${a})` : `rgba(170,185,255,${a})`;
      ctx.lineWidth = width * Math.min(1.6, Math.pow(k, 0.3));
      const [cx, cy] = controlPoint(l);
      let a0 = l.source, a1 = l.target;
      const drawn = f.flare && age < BLOOM_YEARS ? easeOut(Math.max(0, age) / BLOOM_YEARS) : 1;
      // A new thread draws itself out from the artist who was there first.
      if (drawn < 1 && view.arrived.get(a1)! < view.arrived.get(a0)!) [a0, a1] = [a1, a0];
      const x0 = a0.x, y0 = a0.y;
      // Part of the quadratic curve from 0 to `drawn` (de Casteljau).
      const qx = x0 + (cx - x0) * drawn, qy = y0 + (cy - y0) * drawn;
      const ex = qx + (cx + (a1.x - cx) * drawn - qx) * drawn;
      const ey = qy + (cy + (a1.y - cy) * drawn - qy) * drawn;
      ctx.beginPath();
      ctx.moveTo(sx(x0), sy(y0));
      ctx.quadraticCurveTo(sx(qx), sy(qy), sx(ex), sy(ey));
      ctx.stroke();
    }

    // Membership: faint dotted tethers, under the stars.
    ctx.lineCap = 'butt';
    ctx.setLineDash([1.5, 3.5]);
    ctx.lineWidth = 1;
    for (const m of f.members) {
      let a = 0.4;
      if (f.lit && !(f.lit.has(m.member) && f.lit.has(m.group))) a *= 0.2;
      ctx.strokeStyle = `rgba(150,230,215,${a})`;
      ctx.beginPath();
      ctx.moveTo(sx(m.member.x), sy(m.member.y));
      ctx.lineTo(sx(m.group.x), sy(m.group.y));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Nodes: stars with a glow and a bright core; groups as rings.
    for (const node of view.nodes) {
      const deg = view.degree.get(node)!;
      const age = end - view.arrived.get(node)!;
      const bloom = f.flare && age < BLOOM_YEARS ? easeOut(Math.max(0, age) / BLOOM_YEARS) : 1;
      const r = nodeRadius(deg, k) * bloom;
      const x = sx(node.x);
      const y = sy(node.y);
      if (x < -50 || y < -50 || x > f.width + 50 || y > f.height + 50) continue;
      const dim = f.lit !== null && !f.lit.has(node);
      let glowA = dim ? 0.08 : 0.45;
      let glowR = r * 4;
      if (age < FLARE_YEARS && f.flare && !dim) {
        const flare = 1 - age / FLARE_YEARS;
        glowA += 0.5 * flare;
        glowR *= 1 + 1.2 * flare;
      }
      ctx.globalAlpha = glowA;
      ctx.drawImage(this.glow, x - glowR, y - glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = dim ? 0.3 : 1;
      const core = f.selected.has(node) ? '#ffd88a' : '#f4f1ff';
      if (node.type === 'group') {
        ctx.strokeStyle = core;
        ctx.lineWidth = Math.max(1, r * 0.35);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      if (node === f.hoverNode || f.selected.has(node)) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#ffd88a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.drawLabels(f, sx, sy);
  }

  /** Names for the most connected artists, more as you zoom in, never overlapping. */
  private drawLabels(f: FrameState, sx: (x: number) => number, sy: (y: number) => number): void {
    const { ctx, view } = { ctx: this.ctx, view: f.view };
    const k = f.transform.k;
    const must = new Set<GNode>([...f.selected].filter((n) => view.degree.has(n)));
    if (f.hoverNode) must.add(f.hoverNode);
    const ranked = [...view.nodes]
      .filter((n) => !must.has(n) && (f.lit === null || f.lit.has(n)))
      .sort((a, b) => view.degree.get(b)! - view.degree.get(a)! || (a.name < b.name ? -1 : 1));
    const budget = Math.round(14 * k * k + 10);
    const placed: [number, number, number, number][] = [];
    const overlaps = (r: [number, number, number, number]) =>
      placed.some((p) => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]);
    let count = 0;
    for (const node of [...must, ...ranked]) {
      const forced = must.has(node);
      if (!forced && count >= budget) break;
      const deg = view.degree.get(node)!;
      const x = sx(node.x);
      const y = sy(node.y);
      if (x < 0 || y < 0 || x > f.width || y > f.height) continue;
      const size = Math.min(15, 10 + Math.sqrt(deg) * 0.9);
      ctx.font = `${forced ? 600 : 400} ${size}px system-ui, sans-serif`;
      const r = nodeRadius(deg, k);
      const tw = ctx.measureText(node.name).width;
      // Right of the star, else left, else above or below.
      const spots: [number, number][] = [
        [x + r + 4, y],
        [x - r - 4 - tw, y],
        [x - tw / 2, y - r - size / 2 - 3],
        [x - tw / 2, y + r + size / 2 + 3],
      ];
      const boxOf = ([lx, ly]: [number, number]): [number, number, number, number] => [
        lx - 2, ly - size / 2 - 2, lx + tw + 2, ly + size / 2 + 2,
      ];
      const spot = spots.find((p) => !overlaps(boxOf(p))) ?? (forced ? spots[0] : null);
      if (!spot) continue;
      const [lx, ly] = spot;
      placed.push(boxOf(spot));
      count++;
      ctx.fillStyle = forced ? '#ffe2a8' : `rgba(225,228,245,${0.55 + Math.min(0.4, deg / 40)})`;
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.fillText(node.name, lx, ly);
      ctx.shadowBlur = 0;
    }
  }

  private skyFor(w: number, h: number): HTMLCanvasElement {
    const key = `${w}x${h}`;
    if (this.sky && this.skyKey === key) return this.sky;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    grad.addColorStop(0, '#0d1430');
    grad.addColorStop(0.55, '#070b1d');
    grad.addColorStop(1, '#03040a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Faint fixed grain of distant stars.
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < (w * h) / 2500; i++) {
      g.fillStyle = `rgba(200,210,255,${rand() * 0.18})`;
      g.fillRect(rand() * w, rand() * h, 1, 1);
    }
    this.sky = c;
    this.skyKey = key;
    return c;
  }
}

function makeGlow(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(225,230,255,0.9)');
  grad.addColorStop(0.2, 'rgba(180,195,255,0.35)');
  grad.addColorStop(1, 'rgba(120,140,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Distance in screen px from a point to a link's curve, by sampling. */
export function distToLink(l: GLink, px: number, py: number, t: Transform): number {
  const ax = l.source.x * t.k + t.x, ay = l.source.y * t.k + t.y;
  const [lcx, lcy] = controlPoint(l);
  const cx = lcx * t.k + t.x, cy = lcy * t.k + t.y;
  const bx = l.target.x * t.k + t.x, by = l.target.y * t.k + t.y;
  let best = Infinity;
  let prevX = ax, prevY = ay;
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const s = i / steps;
    const u = 1 - s;
    const x = u * u * ax + 2 * u * s * cx + s * s * bx;
    const y = u * u * ay + 2 * u * s * cy + s * s * by;
    best = Math.min(best, segDist(px, py, prevX, prevY, x, y));
    prevX = x;
    prevY = y;
  }
  return best;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const s = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - s * dx, py - ay - s * dy);
}
