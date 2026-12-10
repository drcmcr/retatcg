// Dibujo de medallas en pixel (cuadrícula de 32 × 32; 32 × 48 con listón). Mismo generador que el tablero del sistema.
// Recibe lo que se guardó con la medalla (MedalSpec) y devuelve el SVG como texto: sirve en la app y en las tarjetas OG.
import type { MedalSpec, MedalTier } from "@reta/torneo";

type Cell = number; // y * 64 + x
type Pt = [number, number];
const N = 32;
const key = (x: number, y: number): Cell => y * 64 + x;
const cx = (c: Cell) => c % 64;
const cy = (c: Cell) => Math.floor(c / 64);

function poly(pts: Pt[]): Set<Cell> {
  const out = new Set<Cell>();
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = x + 0.5, py = y + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) out.add(key(x, y));
    }
  }
  return out;
}
const reg = (cx0: number, cy0: number, r: number, n: number, rot: number): Pt[] =>
  Array.from({ length: n }, (_, k) => [cx0 + r * Math.cos(rot + (2 * Math.PI * k) / n), cy0 + r * Math.sin(rot + (2 * Math.PI * k) / n)]);
const star = (R: number, r: number, start: number): Pt[] =>
  Array.from({ length: 8 }, (_, k) => {
    const rr = k % 2 === 0 ? R : r;
    const a = start + (k * Math.PI) / 4;
    return [16 + rr * Math.cos(a), 16 + rr * Math.sin(a)] as Pt;
  });
function circ(x0: number, y0: number, r: number): Set<Cell> {
  const out = new Set<Cell>();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x + 0.5 - x0) ** 2 + (y + 0.5 - y0) ** 2 <= r * r) out.add(key(x, y));
  return out;
}
const nb = (c: Cell) => [c + 1, c - 1, c + 64, c - 64];
const erode = (s: Set<Cell>) => new Set([...s].filter((c) => nb(c).every((n) => s.has(n))));
function dilate(s: Set<Cell>): Set<Cell> {
  const out = new Set(s);
  for (const c of s) for (const n of nb(c)) if (cx(n) >= 0 && cx(n) < N && cy(n) >= 0 && cy(n) < N) out.add(n);
  return out;
}
const minus = (a: Set<Cell>, b: Set<Cell>) => new Set([...a].filter((c) => !b.has(c)));
const and = (a: Set<Cell>, b: Set<Cell>) => new Set([...a].filter((c) => b.has(c)));
const union = (...s: Set<Cell>[]) => new Set(s.flatMap((x) => [...x]));

function path(cells: Iterable<Cell>, dy = 0): string {
  const rows = new Map<number, number[]>();
  for (const c of cells) {
    const y = cy(c);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push(cx(c));
  }
  let out = "";
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(y)!.sort((a, b) => a - b);
    for (let i = 0; i < xs.length; ) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j]! + 1) j++;
      const w = xs[j]! - xs[i]! + 1;
      out += `M${xs[i]} ${y + dy}h${w}v1h-${w}z`;
      i = j + 1;
    }
  }
  return out;
}

const BASES: Record<MedalSpec["base"], () => Set<Cell>[]> = {
  cuadrado: () => [poly([[3, 5], [5, 3], [27, 3], [29, 5], [29, 27], [27, 29], [5, 29], [3, 27]])],
  rombo: () => [poly([[16, 0.6], [31.4, 16], [16, 31.4], [0.6, 16]])],
  hexagono: () => [poly(reg(16, 16, 15.6, 6, -Math.PI / 2))],
  estrella4: () => [poly(star(15.8, 15.8 * 0.47, -Math.PI / 2))],
  estrelladoble: () => [poly(star(13, 5.6, -Math.PI / 4)), poly(star(15.8, 15.8 * 0.42, -Math.PI / 2))],
};
const GEM_R: Partial<Record<MedalSpec["base"], number>> = { estrella4: 5.6, estrelladoble: 5.4 };

function gemShape(kind: string, r: number): Set<Cell> {
  const k = r / 7.4, c = 16;
  switch (kind) {
    case "circulo": return circ(c, c, 6.3 * k);
    case "triangulo": return poly([[c, c - 7.5 * k], [c + 7.5 * k, c + 6 * k], [c - 7.5 * k, c + 6 * k]]);
    case "rombo": return poly([[c, c - 7.8 * k], [c + 7.8 * k, c], [c, c + 7.8 * k], [c - 7.8 * k, c]]);
    case "hexagono": return poly(reg(c, c, 7.4 * k, 6, Math.PI / 2));
    default: return poly([[c - 5.5 * k, c - 5.5 * k], [c + 5.5 * k, c - 5.5 * k], [c + 5.5 * k, c + 5.5 * k], [c - 5.5 * k, c + 5.5 * k]]);
  }
}

export const MEDAL_HEX: Record<string, string> = { lima: "#AAFF01", cian: "#01EEFE", violeta: "#9A78FF", blanco: "#F4F4F5" };
const DEFS = `<defs>
<linearGradient id="rg-lc" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="30" y2="30"><stop offset="0" stop-color="#AAFF01"/><stop offset="1" stop-color="#01EEFE"/></linearGradient>
<linearGradient id="rg-cv" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="30" y2="30"><stop offset="0" stop-color="#01EEFE"/><stop offset="1" stop-color="#9A78FF"/></linearGradient>
<linearGradient id="rg-iso" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="30" y2="30"><stop offset="0" stop-color="#AAFF01"/><stop offset=".38" stop-color="#01EEFE"/><stop offset=".72" stop-color="#9A78FF"/><stop offset="1" stop-color="#5820FF"/></linearGradient>
<linearGradient id="rg-metal" gradientUnits="userSpaceOnUse" x1="4" y1="0" x2="28" y2="32"><stop offset="0" stop-color="#F4F4F5"/><stop offset=".3" stop-color="#A3A3AE"/><stop offset=".5" stop-color="#ECECF0"/><stop offset=".78" stop-color="#7A7A86"/><stop offset="1" stop-color="#C9C9D2"/></linearGradient>
<pattern id="rg-foil" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><rect width="1.5" height="6" fill="#FFFFFF" fill-opacity=".28"/></pattern>
</defs>`;

/** Acabado según el lugar: degradado de marca, metálico (u holográfico en especiales así anunciadas) o plano. */
export function finishOf(spec: Pick<MedalSpec, "gradient" | "holoTop">, tier: MedalTier): "lc" | "cv" | "iso" | "metal" | "flat" {
  if (tier === "campeon") return spec.gradient;
  if (tier === "top") return spec.holoTop ? "iso" : "metal";
  return "flat";
}
const FILL = { lc: "url(#rg-lc)", cv: "url(#rg-cv)", iso: "url(#rg-iso)", metal: "url(#rg-metal)", flat: "#6E6E7A" } as const;
const MARKS: Record<MedalTier, number> = { campeon: 3, top: 2, participante: 1 };

const cache = new Map<string, { inner: string; h: number; sil: string }>();

/** Cuerpo del SVG (sin la etiqueta svg) y alto de la cuadrícula. */
export function medalBody(spec: MedalSpec): { inner: string; h: number; sil: string } {
  const id = JSON.stringify([spec.base, spec.gems, spec.gem, spec.color, spec.gradient, spec.ribbon, spec.tier, spec.holoTop ?? false]);
  const hit = cache.get(id);
  if (hit) return hit;
  const finish = finishOf(spec, spec.tier);
  const holo = finish === "lc" || finish === "cv" || finish === "iso";
  const layers = BASES[spec.base]();
  const all = union(...layers);
  const s: string[] = [];
  const off = spec.ribbon ? 12 : 0;
  if (spec.ribbon) {
    const L = new Set<Cell>(), R = new Set<Cell>();
    for (let y = 0; y < 14; y++) {
      const a = Math.floor(7 + y * 0.32);
      for (let x = a; x < 16; x++) L.add(key(x, y));
      for (let x = 16; x < 32 - a; x++) R.add(key(x, y));
    }
    const clasp = new Set<Cell>();
    for (let x = 10; x < 22; x++) { clasp.add(key(x, 11)); clasp.add(key(x, 12)); }
    const mid = minus(new Set([...L, ...R].filter((c) => cx(c) === 15 || cx(c) === 16)), clasp);
    s.push(`<path d="${path(minus(L, clasp))}" fill="${MEDAL_HEX[spec.ribbon[0]]}"/><path d="${path(minus(R, clasp))}" fill="${MEDAL_HEX[spec.ribbon[1]]}"/>`);
    s.push(spec.tier === "campeon" ? `<path d="${path(mid)}" fill="#FFFFFF"/>` : `<path d="${path(mid)}" fill="#0E0E12" fill-opacity=".35"/>`);
    s.push(`<path d="${path(clasp)}" fill="#B4B4BE"/><path d="${path([...clasp].filter((c) => cy(c) === 11))}" fill="#F4F4F5"/>`);
  }
  s.push(`<g transform="translate(0 ${off})">`);
  layers.forEach((B, k) => {
    const ring = minus(B, erode(B));
    const light = new Set([...ring].filter((c) => cx(c) - 16 + (cy(c) - 16) < 0));
    s.push(`<path d="${path(B)}" fill="${FILL[finish]}"/>`);
    if (holo) s.push(`<path d="${path(B)}" fill="url(#rg-foil)"/>`);
    if (layers.length === 2 && k === 0) s.push(`<path d="${path(B)}" fill="#0E0E12" fill-opacity="${finish === "flat" ? ".3" : ".45"}"/>`);
    if (finish !== "flat") s.push(`<path d="${path(light)}" fill="#FFFFFF" fill-opacity=".5"/>`);
    if (finish !== "flat" || layers.length === 2) s.push(`<path d="${path(minus(ring, light))}" fill="#0E0E12" fill-opacity=".35"/>`);
  });
  const r = GEM_R[spec.base] ?? 7.4;
  let gems: [Set<Cell>, string][];
  if (spec.gems === "constelacion") {
    gems = ([[11.4, 11.4, "lima"], [20.6, 11.4, "cian"], [20.6, 20.6, "violeta"], [11.4, 20.6, "blanco"]] as const).map(([x, y, c]) => [
      poly([[x, y - 2.7], [x + 2.7, y], [x, y + 2.7], [x - 2.7, y]]), c,
    ]);
  } else {
    gems = [[gemShape(spec.gem, r), spec.color]];
    if (spec.gems === "dos") gems.push([poly([[16, 12.4], [19.6, 16], [16, 19.6], [12.4, 16]]), spec.color === "blanco" ? "lima" : "blanco"]);
  }
  s.push(`<path d="${path(and(union(...gems.map(([g]) => dilate(g))), all))}" fill="#0E0E12"/>`);
  gems.forEach(([g, c], i) => {
    if (spec.gems === "dos" && i === 1) s.push(`<path d="${path(minus(dilate(g), g))}" fill="#0E0E12"/>`);
    s.push(`<path d="${path(g)}" fill="${MEDAL_HEX[c]}"/>`);
    if (finish !== "flat") {
      const hl = [...g].sort((a, b) => cx(a) + cy(a) - (cx(b) + cy(b)) || a - b).slice(0, 2);
      s.push(`<path d="${path(hl)}" fill="#FFFFFF"/>`);
    }
  });
  const n = MARKS[spec.tier];
  const w = n * 2 + (n - 1), x0 = 16 - Math.floor(w / 2);
  const pips: Cell[] = [];
  for (let k = 0; k < n; k++) for (const d of [0, 1]) for (const e of [0, 1]) pips.push(key(x0 + k * 3 + d, 33 + e));
  s.push(`<path d="${path(pips)}" fill="${finish === "flat" ? "#B4B4BE" : "#F4F4F5"}"/>`);
  s.push("</g>");
  // Silueta (un solo trazo blanco) para recortar el foil animado a la forma de la medalla.
  const ribbonCells: Cell[] = [];
  if (spec.ribbon) {
    for (let y = 0; y < 14; y++) {
      const a = Math.floor(7 + y * 0.32);
      for (let x = a; x < 32 - a; x++) ribbonCells.push(key(x, y));
    }
  }
  const sil = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 ${36 + off}" shape-rendering="crispEdges"><path d="${path(ribbonCells)}" fill="#fff"/><g transform="translate(0 ${off})"><path d="${path([...all, ...pips])}" fill="#fff"/></g></svg>`;
  const out = { inner: DEFS + s.join(""), h: 36 + off, sil };
  cache.set(id, out);
  return out;
}

/** SVG completo como texto (para tarjetas OG y descargas). */
export function medalSvg(spec: MedalSpec, size: number): string {
  const { inner, h } = medalBody(spec);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${Math.round((size * h) / 32)}" viewBox="0 0 32 ${h}" shape-rendering="crispEdges">${inner}</svg>`;
}
