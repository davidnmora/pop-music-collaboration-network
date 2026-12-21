// Drives a story step's era: plays its end forward, or glides start and end to the step's era. App owns the era;
// this only calls `set` once per frame, and can be paused, resumed and stopped.
import type { GLink, GNode, Graph } from './data';
import type { StoryStep } from './stories';

export type TweenKind = 'play' | 'glide';

/** Linear with a soft start and finish, so a play does not lurch in or stop dead. */
const softLinear = (x: number) => 0.6 * x + 0.4 * (x * x * (3 - 2 * x));
const cubicInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export class EraTween {
  /** What is running or paused; null when idle. */
  kind = $state<TweenKind | null>(null);
  paused = $state(false);

  private s0 = 0;
  private e0 = 0;
  private s1 = 0;
  private e1 = 0;
  private ms = 1;
  private elapsed = 0;
  private last = 0;
  private raf = 0;

  constructor(private set: (start: number, end: number, kind: TweenKind) => void) {}

  run(kind: TweenKind, from: [number, number], to: [number, number], ms: number): void {
    this.stop();
    [this.s0, this.e0] = from;
    [this.s1, this.e1] = to;
    this.ms = Math.max(1, ms);
    this.elapsed = 0;
    this.kind = kind;
    this.paused = false;
    this.set(this.s0, this.e0, kind);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  pause(): void {
    if (!this.kind || this.paused) return;
    cancelAnimationFrame(this.raf);
    this.paused = true;
  }

  resume(): void {
    if (!this.kind || !this.paused) return;
    this.paused = false;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.kind = null;
    this.paused = false;
  }

  private frame = (now: number) => {
    const kind = this.kind;
    if (!kind) return;
    this.elapsed += Math.min(100, now - this.last);
    this.last = now;
    const x = Math.min(1, this.elapsed / this.ms);
    const e = kind === 'play' ? softLinear(x) : cubicInOut(x);
    this.set(this.s0 + (this.s1 - this.s0) * e, this.e0 + (this.e1 - this.e0) * e, kind);
    if (x >= 1) {
      this.kind = null;
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
  };
}

/** The artists a step lights as if selected, and the links it draws brightest (unknown ids are skipped). */
export function stepTargets(g: Graph, step: StoryStep | null): { nodes: GNode[]; links: GLink[] } {
  if (!step) return { nodes: [], links: [] };
  const nodes = (step.highlight ?? []).map((id) => g.nodeById.get(id)).filter((n): n is GNode => !!n);
  const links: GLink[] = [];
  for (const [a, b] of step.links ?? []) {
    const na = g.nodeById.get(a);
    const nb = g.nodeById.get(b);
    const l = na && nb ? na.links.find((x) => x.source === nb || x.target === nb) : undefined;
    if (l) links.push(l);
  }
  return { nodes, links };
}

/** Ids the camera should fit for a step, or null for the whole graph. */
export function focusIds(step: StoryStep): string[] | null {
  if (!step.focus) return null;
  if (step.focus === 'highlight') return [...(step.highlight ?? []), ...(step.links ?? []).flat()];
  return step.focus;
}
