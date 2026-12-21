// Photo cut-outs of artists' heads, drawn in place of their star when Faces is on. Nothing here is fetched until
// the visitor asks for faces (or opens About, which lists the credits).
import type { GNode, Graph } from './data';

/** 'gray' evens out the mix of colour and black-and-white sources; 'color' keeps the photos as they are. */
const TONE: 'gray' | 'color' = 'gray';

export interface FaceCredit {
  id: string;
  name: string;
  author: string;
  license: string;
  url: string;
}

export interface FaceSet {
  /** Artist ids with a face (images may still be loading or have failed). */
  ids: Set<string>;
  /** Tone-processed images, filled in as they load. */
  images: Map<GNode, CanvasImageSource>;
  /** Image size in px, face box width and eye line as fractions of it. */
  size: number;
  faceWidth: number;
  eyeLine: number;
  credits: FaceCredit[];
}

interface FacesJson {
  size: number;
  faceWidth: number;
  eyeLine: number;
  faces: Record<string, { name: string; source: string; url: string; license: string; author: string }>;
}

let json: Promise<FacesJson> | null = null;
const fetchJson = () =>
  (json ??= fetch('data/faces.json').then((r) => {
    if (!r.ok) throw new Error(`faces.json: ${r.status}`);
    return r.json();
  }));

function creditsFor(graph: Graph, j: FacesJson): FaceCredit[] {
  return Object.entries(j.faces)
    .filter(([id]) => graph.nodeById.has(id))
    .map(([id, f]) => ({ id, name: graph.nodeById.get(id)!.name, author: f.author, license: f.license, url: f.url }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Ids of the artists that have a face (no images fetched), for the tooltip and search. */
export async function loadFaceIds(): Promise<Set<string>> {
  return new Set(Object.keys((await fetchJson()).faces));
}

/** Credits for the faces in the graph, alphabetical. */
export async function loadFaceCredits(graph: Graph): Promise<FaceCredit[]> {
  return creditsFor(graph, await fetchJson());
}

let loading: Promise<FaceSet> | null = null;

/**
 * Fetch the face list, then one image per face in the graph. `onProgress` is called (at most once per animation
 * frame) as images arrive; a failed image is skipped. Resolves once every image has loaded or failed.
 */
export function loadFaces(graph: Graph, onProgress: (set: FaceSet) => void): Promise<FaceSet> {
  return (loading ??= fetchJson().then((j) => {
    const credits = creditsFor(graph, j);
    const set: FaceSet = {
      ids: new Set(credits.map((c) => c.id)),
      images: new Map(),
      size: j.size,
      faceWidth: j.faceWidth,
      eyeLine: j.eyeLine,
      credits,
    };
    let pending = false;
    const notify = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        onProgress(set);
      });
    };
    notify();
    return Promise.all(
      credits.map((c) =>
        loadImage(`faces/${c.id}.webp`)
          .then((img) => {
            set.images.set(graph.nodeById.get(c.id)!, toned(img));
            notify();
          })
          .catch(() => {}),
      ),
    ).then(() => set);
  }));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** One even tone for every photo: luminance with a slight contrast lift and a faint cool cast, alpha kept. */
function toned(img: HTMLImageElement): CanvasImageSource {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  if (TONE === 'color') return c;
  const data = g.getImageData(0, 0, c.width, c.height);
  const p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] === 0) continue;
    const l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
    const v = Math.min(255, Math.max(0, (l - 128) * 1.12 + 136));
    p[i] = v * 0.94;
    p[i + 1] = v * 0.97;
    p[i + 2] = Math.min(255, v * 1.03 + 6);
  }
  g.putImageData(data, 0, 0);
  return c;
}

export type CreditPart = { text: string; href?: string };

/** A source string as text and links: one link if it is a single URL, else each http(s) URL linked in place. */
export function sourceParts(url: string): CreditPart[] {
  const s = url.trim();
  if (/^https?:\/\/\S+$/.test(s)) return [{ text: s, href: s }];
  const parts: CreditPart[] = [];
  let at = 0;
  for (const m of s.matchAll(/https?:\/\/[^\s;]+/g)) {
    if (m.index! > at) parts.push({ text: s.slice(at, m.index) });
    parts.push({ text: m[0], href: m[0] });
    at = m.index! + m[0].length;
  }
  if (at < s.length) parts.push({ text: s.slice(at) });
  return parts;
}
