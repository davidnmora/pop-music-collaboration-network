// Canvas 2D renderer. Everything it needs arrives in one FrameState, so another renderer
// (WebGL, say) can replace it behind the same draw() call.
import { controlPoint, countInRange, type GLink, type GMember, type GNode } from './data';

export type Box = [number, number, number, number];
const overlap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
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
  /** How strongly artists outside `lit` are dimmed, 0 (not at all) to 1 (fully); eased by the caller. */
  dim: number;
  /** Links drawn brightest (between selected artists, or around the hovered one). */
  strong: Set<GLink> | null;
  /** Threads of the groups a focused artist belongs to: lit in the tether's colour, less bright than `strong`. */
  via: Set<GLink>;
  selected: Set<GNode>;
  /** Artists a story points at: labelled and ringed like selected ones, without the gold core. */
  emphasis: Set<GNode>;
  hoverNode: GNode | null;
  hoverLink: GLink | null;
  /** Membership tethers to draw (both artists present in the era). */
  members: GMember[];
  /** Screen boxes kept clear of labels (title, year, controls), in CSS px: [x0, y0, x1, y1]. */
  avoid: Box[];
  /** Height of the controls band at the bottom, in CSS px. */
  bottomBand: number;
  /** Flare new arrivals, bloom stars in and draw threads in (during play, unless the visitor asks for less motion). */
  flare: boolean;
  /** Head cut-outs drawn in place of the star core, or null when Faces is off. */
  faces: Map<GNode, CanvasImageSource> | null;
}

const FLARE_YEARS = 1.2;
/** A star grows to full size, and a thread draws itself across, over this many years of era time. */
const BLOOM_YEARS = 0.3;

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/** A thread's base width in CSS px: grows with the square root of shared songs, so a one-off is a hairline and
 * Drake × Lil Wayne a cable. */
export function linkWidth(songs: number): number {
  return Math.min(8, 0.6 + 1.5 * (Math.sqrt(songs) - 1));
}

/** Threads are drawn in ascending key: highlighted over lit over dimmed, thicker over thinner within each. Picking
 * prefers the highest. */
export function linkDrawKey(songs: number, strong: boolean, dimmed: boolean): number {
  return (strong ? 2e3 : dimmed ? 0 : 1e3) + linkWidth(songs);
}

/** Scale of a thread's width with zoom. */
export const linkZoom = (k: number) => Math.min(1.6, Math.pow(k, 0.3));

export function nodeRadius(deg: number, k: number): number {
  return (1.4 + Math.sqrt(deg) * 1.15) * Math.pow(k, 0.45);
}

// Face geometry. Every cut-out is normalised: the face box is FACE_BOX of the image width, horizontally centred.
const FACE_BOX = 0.3;
/** Visual centre of the head (hair included), as a fraction of the image height; it sits on the node. */
const HEAD_CY = 0.43;
/** Radius of the head with its hair, in face widths: rings, labels and hit tests clear this. */
const HEAD_R = 0.78;
/** Half the head's width, hair included, in face widths: side labels clear this. */
const HEAD_HALF_W = 0.6;

/**
 * Width of the face box drawn for an artist, in CSS px: a little over twice the star radius, with a floor so a
 * one-hit artist is still recognisable. The floor shrinks when zoomed far out (a story's whole-graph camera) so the
 * dense centre stays readable, and grows a little when zoomed in.
 */
export function faceWidth(deg: number, k: number): number {
  const floor = Math.min(22, Math.max(10, 18 * Math.sqrt(k)));
  return Math.max(floor, 2.2 * nodeRadius(deg, k));
}

/** Radius an artist takes on screen: the star, or the head when it is drawn as a face. */
export function drawRadius(deg: number, k: number, hasFace: boolean): number {
  return hasFace ? faceWidth(deg, k) * HEAD_R : nodeRadius(deg, k);
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private glow: HTMLCanvasElement;
  private sky: HTMLCanvasElement | null = null;
  private skyKey = '';
  // Faces to draw after the stars this frame, reused between frames.
  private faceNodes: GNode[] = [];
  private faceOrder: number[] = [];
  private faceW: number[] = [];
  private faceKey: number[] = [];
  private faceX: number[] = [];
  private faceY: number[] = [];
  private faceDim: number[] = [];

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
    // Alpha multiplier for something outside `lit`, given its multiplier at full dimming.
    const fade = (full: number) => 1 + (full - 1) * f.dim;
    // With faces on, the stars and threads step back so the photos read first.
    const tone = f.faces ? 0.6 : 1;

    // Links: threads of light.
    ctx.globalCompositeOperation = 'lighter';
    ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
    ctx.lineCap = 'round';
    // Draw order: thin under thick, and lit threads (strong, then hovered) over the rest, so what is on top is also
    // what the pointer picks (see linkDrawKey).
    const order = view.links.slice();
    const drawKey = new Map<GLink, number>();
    for (const l of order) {
      const dimmed = f.lit !== null && !(f.lit.has(l.source) && f.lit.has(l.target));
      drawKey.set(l, linkDrawKey(view.linkSongs.get(l)!, f.strong?.has(l) ?? false, dimmed) + (l === f.hoverLink ? 1e4 : 0));
    }
    order.sort((p, q) => drawKey.get(p)! - drawKey.get(q)!);
    for (const l of order) {
      const n = view.linkSongs.get(l)!;
      let a = 0.2 + 0.14 * Math.log2(1 + n);
      let width = linkWidth(n);
      const age = end - view.linkArrived.get(l)!;
      if (age < FLARE_YEARS && f.flare) {
        const flare = 1 - age / FLARE_YEARS;
        a += 0.6 * flare;
        width += 1.2 * flare;
      }
      const isStrong = f.strong?.has(l) ?? false;
      if (f.lit && !isStrong && !(f.lit.has(l.source) && f.lit.has(l.target))) a *= fade(0.08);
      if (isStrong) {
        a = Math.max(a, 0.75);
        width += 0.6;
      }
      if (l === f.hoverLink) {
        a = 1;
        width += 1;
      }
      const isVia = !isStrong && l !== f.hoverLink && f.via.has(l);
      if (isVia) a = Math.max(a, 0.6);
      else if (!isStrong && l !== f.hoverLink) a *= tone;
      ctx.strokeStyle =
        isStrong || l === f.hoverLink ? `rgba(255,214,140,${a})` : isVia ? `rgba(150,230,215,${a})` : `rgba(170,185,255,${a})`;
      ctx.lineWidth = width * linkZoom(k);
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
      if (f.lit && !(f.lit.has(m.member) && f.lit.has(m.group))) a *= fade(0.12);
      ctx.strokeStyle = `rgba(150,230,215,${a})`;
      ctx.beginPath();
      ctx.moveTo(sx(m.member.x), sy(m.member.y));
      ctx.lineTo(sx(m.group.x), sy(m.group.y));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Nodes: stars with a glow and a bright core; groups as rings. Faces keep a softer glow here and are drawn
    // after the loop.
    let nFaces = 0;
    for (const node of view.nodes) {
      const deg = view.degree.get(node)!;
      const age = end - view.arrived.get(node)!;
      const bloom = f.flare && age < BLOOM_YEARS ? easeOut(Math.max(0, age) / BLOOM_YEARS) : 1;
      const face = f.faces !== null && f.faces.has(node);
      const r = drawRadius(deg, k, face) * bloom;
      const x = sx(node.x);
      const y = sy(node.y);
      const margin = face ? 50 + r : 50;
      if (x < -margin || y < -margin || x > f.width + margin || y > f.height + margin) continue;
      const dim = f.lit !== null && !f.lit.has(node) ? f.dim : 0;
      if (face) {
        const i = nFaces++;
        this.faceNodes[i] = node;
        this.faceW[i] = faceWidth(deg, k) * bloom;
        this.faceX[i] = x;
        this.faceY[i] = y;
        this.faceDim[i] = dim;
        // Draw order: dimmed under lit, ringed artists on top, smaller under bigger within each.
        const ringed = node === f.hoverNode || f.selected.has(node) || f.emphasis.has(node);
        this.faceKey[i] = this.faceW[i] + (dim > 0 ? 0 : 1e4) + (ringed ? 2e4 : 0);
        let glowA = 0.3 - 0.27 * dim;
        let glowR = r * 1.9;
        if (age < FLARE_YEARS && f.flare && dim < 0.5) {
          const flare = 1 - age / FLARE_YEARS;
          glowA += 0.4 * flare;
          glowR *= 1 + 0.6 * flare;
        }
        ctx.globalAlpha = glowA;
        ctx.drawImage(this.glow, x - glowR, y - glowR, glowR * 2, glowR * 2);
        continue;
      }
      let glowA = 0.45 - 0.41 * dim;
      let glowR = r * 4;
      if (age < FLARE_YEARS && f.flare && dim < 0.5) {
        const flare = 1 - age / FLARE_YEARS;
        glowA += 0.5 * flare;
        glowR *= 1 + 1.2 * flare;
      }
      const sel = f.selected.has(node);
      ctx.globalAlpha = glowA * (sel ? 1 : tone);
      ctx.drawImage(this.glow, x - glowR, y - glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = (1 - 0.82 * dim) * (sel ? 1 : tone);
      const core = sel ? '#ffd88a' : f.faces ? '#c9cbe0' : '#f4f1ff';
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
      if (node === f.hoverNode || f.selected.has(node) || f.emphasis.has(node)) {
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
    if (nFaces) this.drawFaces(f, nFaces);
    this.drawLabels(f, sx, sy);
  }

  /** Faces collected by the node loop, opaque: dimmed first, then lit, then ringed; smallest first within each. */
  private drawFaces(f: FrameState, n: number): void {
    const { ctx, faceOrder: order, faceW: fw, faceKey: key } = this;
    order.length = n;
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => key[a] - key[b]);
    const quality = ctx.imageSmoothingQuality;
    ctx.imageSmoothingQuality = 'high';
    for (let j = 0; j < n; j++) {
      const i = order[j];
      const node = this.faceNodes[i];
      const img = f.faces!.get(node)!;
      const w = fw[i];
      if (w < 0.5) continue;
      const s = w / FACE_BOX;
      const x = this.faceX[i], y = this.faceY[i];
      ctx.globalAlpha = 1 - 0.84 * this.faceDim[i];
      ctx.drawImage(img, x - s / 2, y - s * HEAD_CY, s, s);
      if (node === f.hoverNode || f.selected.has(node) || f.emphasis.has(node)) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#ffd88a';
        ctx.lineWidth = f.selected.has(node) ? 2 : 1.4;
        ctx.beginPath();
        ctx.arc(x, y, w * HEAD_R + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.imageSmoothingQuality = quality;
  }

  /**
   * Labels in two tiers. Anchors, the most charted artists present in the era, get large type (larger for more
   * popular ones), a short name where there is one ("Elvis"), the first pick of places, a leader line when they must
   * sit further out, and a pin at the screen edge when their star is off screen. Other artists get small type, only
   * when significant now (collaborators in the era, weighted to the last two years) and only where they fit.
   */
  private drawLabels(f: FrameState, sx: (x: number) => number, sy: (y: number) => number): void {
    const { ctx } = this;
    const { view } = f;
    const k = f.transform.k;
    const top = 0, bottom = f.height - f.bottomBand;
    const placed: Box[] = [...f.avoid];
    const free = (b: Box) => b[0] >= 0 && b[2] <= f.width && b[1] >= top && b[3] <= bottom && !placed.some((p) => overlap(b, p));
    const visible = (n: GNode) => f.lit === null || f.lit.has(n);
    // Under a light dim (hover) the unlit keep their labels, faded; under a full one (selection, story) they drop.
    const hideUnlit = f.dim > 0.8;
    const labelAlpha = (n: GNode, a: number) => (visible(n) ? a : a * (1 - 0.8 * f.dim));
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';

    const write = (text: string, lx: number, ly: number, size: number, weight: number, color: string) => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.shadowBlur = size > 12 ? 6 : 4;
      ctx.fillText(text, lx, ly);
      ctx.shadowBlur = 0;
    };
    // Try places around a star, nearest first; returns the box used, or null.
    const place = (node: GNode, text: string, size: number, weight: number, rings: number[]): Box | null => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      const tw = ctx.measureText(text).width;
      const x = sx(node.x), y = sy(node.y);
      // Labels hug what is drawn: a head is narrower than it is tall (hair), and a star's core is smaller than r.
      const deg = view.degree.get(node) ?? 1;
      const face = f.faces !== null && f.faces.has(node);
      const rx = face ? faceWidth(deg, k) * HEAD_HALF_W : nodeRadius(deg, k) * 0.75;
      const ry = face ? faceWidth(deg, k) * HEAD_R : rx;
      const r = rx;
      for (const gap of rings) {
        const d = rx + gap, e = ry + gap;
        const spots: [number, number][] = [
          [x + d, y], [x - d - tw, y], [x - tw / 2, y - e - size / 2], [x - tw / 2, y + e + size / 2],
          [x + d * 0.7, y - e * 0.7 - size / 2], [x + d * 0.7, y + e * 0.7 + size / 2],
          [x - d * 0.7 - tw, y - e * 0.7 - size / 2], [x - d * 0.7 - tw, y + e * 0.7 + size / 2],
        ];
        for (const [lx, ly] of gap > 6 ? spots : spots.slice(0, 4)) {
          const b: Box = [lx - 2, ly - size / 2 - 1, lx + tw + 2, ly + size / 2 + 1];
          if (!free(b)) continue;
          placed.push(b);
          if (gap > 6) {
            // Leader line from the star to the near edge of the label.
            const ex = Math.max(b[0], Math.min(b[2], x)), ey = Math.max(b[1], Math.min(b[3], y));
            ctx.strokeStyle = 'rgba(220,225,245,0.35)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x + ((ex - x) * r) / Math.hypot(ex - x, ey - y), y + ((ey - y) * r) / Math.hypot(ex - x, ey - y));
            ctx.lineTo(ex, ey);
            ctx.stroke();
          }
          return b;
        }
      }
      return null;
    };
    const onScreen = (n: GNode) => {
      const x = sx(n.x), y = sy(n.y);
      return x >= 0 && x <= f.width && y >= top && y <= bottom;
    };

    // 1. Selected, emphasized and hovered artists: full name, always.
    const must = [...f.selected].filter((n) => view.degree.has(n));
    for (const n of f.emphasis) if (view.degree.has(n) && !f.selected.has(n)) must.push(n);
    if (f.hoverNode && !must.includes(f.hoverNode)) must.push(f.hoverNode);
    for (const n of must) {
      if (!onScreen(n)) continue;
      const b = place(n, n.name, 14, 600, [2, 18, 34]);
      if (b) write(n.name, b[0] + 2, (b[1] + b[3]) / 2, 14, 600, '#ffe2a8');
    }

    // 2. Anchors.
    // Smaller screens get fewer and smaller labels.
    const screen = Math.max(0.7, Math.min(1, Math.sqrt((f.width * f.height) / (1300 * 800))));
    const anchorCount = Math.max(6, Math.min(40, Math.round(16 * screen * screen * Math.pow(k, 0.7))));
    // Ranked within the decade their chart career centres on, then taken in turn from each decade, so Elvis and the
    // Beatles are anchors beside Drake and Taylor Swift. Type size is relative to the decade's leader.
    const byDecade = new Map<number, GNode[]>();
    for (const n of view.nodes) {
      if (n.points <= 0 || must.includes(n)) continue;
      // The few 1950s careers join the 1960s.
      const d = Math.max(196, Math.floor((n.chartYear ?? 0) / 10));
      if (!byDecade.has(d)) byDecade.set(d, []);
      byDecade.get(d)!.push(n);
    }
    const decades = [...byDecade.values()].map((list) => list.sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : 1)));
    const anchors: GNode[] = [];
    const lead = new Map<GNode, number>();
    for (let rank = 0; anchors.length < anchorCount && decades.some((d) => d.length > rank); rank++)
      for (const d of decades) {
        if (rank >= d.length || anchors.length >= anchorCount) continue;
        anchors.push(d[rank]);
        lead.set(d[rank], d[0].points);
      }
    anchors.sort((a, b) => b.points / lead.get(b)! - a.points / lead.get(a)! || b.points - a.points);
    // Only the most popular anchors (each decade's leaders first) pin to the screen edge when off screen.
    const PINS = 7;
    const offscreen: GNode[] = [];
    for (const [i, n] of anchors.entries()) {
      if (!onScreen(n)) {
        if (i < PINS) offscreen.push(n);
        continue;
      }
      const text = n.short || n.name;
      const size = Math.round((12 + 6 * Math.sqrt(n.points / lead.get(n)!)) * screen);
      const b = place(n, text, size, 500, [2, 16, 30, 46]);
      if (b) write(text, b[0] + 2, (b[1] + b[3]) / 2, size, 500, `rgba(246,242,232,${labelAlpha(n, 0.95)})`);
    }
    // Off-screen anchors pin to the nearest edge, with an arrow toward the star.
    for (const n of offscreen) {
      if (!visible(n) && hideUnlit) continue;
      const text = n.short || n.name;
      const size = Math.round(13 * Math.max(0.9, screen));
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      const x = sx(n.x), y = sy(n.y);
      const cx = f.width / 2, cy = (top + bottom) / 2;
      const dx = x - cx, dy = y - cy;
      const s = Math.min((f.width / 2 - 14) / Math.abs(dx || 1e-6), ((bottom - top) / 2 - 12) / Math.abs(dy || 1e-6));
      const px = cx + dx * s, py = cy + dy * s;
      const arrow = Math.abs(dx) * ((bottom - top) / 2) > Math.abs(dy) * (f.width / 2) ? (dx > 0 ? '→' : '←') : dy > 0 ? '↓' : '↑';
      const label = arrow === '←' || arrow === '↑' ? `${arrow} ${text}` : `${text} ${arrow}`;
      const tw = ctx.measureText(label).width;
      const lx = Math.max(6, Math.min(f.width - tw - 6, px - tw / 2));
      const ly = Math.max(top + size, Math.min(bottom - size, py));
      const b: Box = [lx - 2, ly - size / 2 - 1, lx + tw + 2, ly + size / 2 + 1];
      if (placed.some((p) => overlap(b, p))) continue;
      placed.push(b);
      write(label, lx, ly, size, 600, `rgba(255,232,190,${labelAlpha(n, 0.85)})`);
    }

    // 3. Other artists significant now, small, only where they fit.
    const recent = (n: GNode) => countInRange(n.times, view.end - 2, view.end);
    const score = (n: GNode) => view.degree.get(n)! * (1 + recent(n));
    const anchorSet = new Set(anchors);
    // Zoomed in there is room, so minor artists get names too wherever they fit (still most significant first).
    const minScore = k >= 2.5 ? 0 : k >= 1.6 ? 2 : 3;
    const rest = view.nodes
      .filter((n) => !anchorSet.has(n) && !must.includes(n) && (visible(n) || !hideUnlit) && onScreen(n))
      .map((n) => [n, score(n)] as const)
      .filter(([, s]) => s >= minScore)
      .sort((a, b) => b[1] - a[1] || (a[0].id < b[0].id ? -1 : 1));
    // Zoomed out the small names are hard to read, so far fewer of them.
    const budget = Math.round((k >= 1 ? 6 + 14 * k * k : 20 * k * k) * screen * screen);
    let count = 0;
    for (const [n] of rest) {
      if (count >= budget) break;
      const size = Math.round(11 * Math.max(0.9, screen));
      const b = place(n, n.name, size, 400, [2]);
      if (!b) continue;
      count++;
      write(n.name, b[0] + 2, (b[1] + b[3]) / 2, size, 400, `rgba(205,210,232,${labelAlpha(n, 0.7)})`);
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
