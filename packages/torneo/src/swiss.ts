import { seededRandom, shuffle } from "./rng";
import { MATCH_POINTS, matchOutcome, pairKey, playedPairs } from "./scoring";
import type { MatchRecord, Pairing, Player, PlayerId } from "./types";

export interface SwissRoundInput {
  players: readonly Player[];
  /** Resultados confirmados de las rondas anteriores. */
  matches: readonly MatchRecord[];
  /** Semilla de esta ronda (se guarda con la ronda para poder reproducirla). */
  seed: string;
  /**
   * Horarios en que cada jugador puede jugar esta ronda (inicio de cada bloque, ms).
   * Solo desempata: entre rivales igual de cercanos en puntos, prefiere a quien comparte horario.
   * Nunca cambia el orden por puntos ni permite revanchas.
   */
  availability?: ReadonlyMap<PlayerId, readonly number[]>;
}

export interface SwissRoundResult {
  pairings: Pairing[];
  /** Cuántas revanchas fueron inevitables (0 en casi todos los torneos). */
  rematches: number;
}

/** Límite de pasos de búsqueda antes de aceptar revanchas. */
const SEARCH_BUDGET = 200_000;

/**
 * Empareja una ronda suiza.
 * 1. Ordena por puntos; dentro del mismo puntaje, orden aleatorio con semilla.
 * 2. Con número impar, el bye va al jugador de menor puntaje que no haya tenido bye.
 * 3. Empareja de arriba hacia abajo con el rival más cercano en puntos; si un grupo queda impar, el sobrante baja al siguiente.
 * 4. Nunca repite enfrentamientos salvo que sea matemáticamente imposible; en ese caso minimiza las revanchas.
 * 5. Con disponibilidad: entre rivales a la misma distancia en puntos, primero los que comparten algún horario.
 */
export function pairSwissRound(input: SwissRoundInput): SwissRoundResult {
  const active = input.players.filter((p) => !p.dropped).map((p) => p.id);
  if (active.length < 2) throw new Error("Se necesitan al menos 2 jugadores activos para emparejar.");

  const points = new Map<PlayerId, number>(active.map((id) => [id, 0]));
  const hadBye = new Set<PlayerId>();
  for (const m of input.matches) {
    if (m.b === null) {
      hadBye.add(m.a);
      if (points.has(m.a)) points.set(m.a, points.get(m.a)! + MATCH_POINTS.win);
      continue;
    }
    const o = matchOutcome(m);
    const add = (id: PlayerId, v: number) => points.has(id) && points.set(id, points.get(id)! + v);
    if (o === "A") add(m.a, MATCH_POINTS.win);
    else if (o === "B") add(m.b, MATCH_POINTS.win);
    else if (o === "DRAW") {
      add(m.a, MATCH_POINTS.draw);
      add(m.b, MATCH_POINTS.draw);
    }
  }
  const played = playedPairs(input.matches);

  const rand = seededRandom(input.seed);
  const shuffled = shuffle(active, rand);
  const order = new Map(shuffled.map((id, i) => [id, i]));
  const sorted = shuffled.slice().sort((x, y) => points.get(y)! - points.get(x)! || order.get(x)! - order.get(y)!);

  const byeCandidates: (PlayerId | null)[] = [];
  if (sorted.length % 2 === 1) {
    const fromBottom = sorted.slice().reverse();
    byeCandidates.push(...fromBottom.filter((id) => !hadBye.has(id)));
    if (byeCandidates.length === 0) byeCandidates.push(...fromBottom);
  } else {
    byeCandidates.push(null);
  }

  for (const allowRematch of [false, true]) {
    for (const bye of byeCandidates) {
      const pool = sorted.filter((id) => id !== bye);
      const budget = { left: SEARCH_BUDGET };
      const found = pairPool(pool, played, points, allowRematch, budget, input.availability);
      const pairs = found && input.availability ? improveBySlots(found, played, points, input.availability) : found;
      if (pairs) {
        const pairings: Pairing[] = pairs.map(([a, b], i) => ({ table: i + 1, a, b }));
        if (bye !== null) pairings.push({ table: pairings.length + 1, a: bye, b: null });
        const rematches = pairs.filter(([a, b]) => played.has(pairKey(a, b))).length;
        return { pairings, rematches };
      }
    }
  }
  throw new Error("No fue posible emparejar la ronda.");
}

/**
 * Búsqueda con retroceso: toma al primero sin pareja y prueba rivales en orden
 * de cercanía de puntos. Con `allowRematch`, las revanchas se prueban al final.
 */
function pairPool(
  pool: readonly PlayerId[],
  played: Set<string>,
  points: Map<PlayerId, number>,
  allowRematch: boolean,
  budget: { left: number },
  availability?: ReadonlyMap<PlayerId, readonly number[]>,
): [PlayerId, PlayerId][] | null {
  const used = new Set<PlayerId>();
  const out: [PlayerId, PlayerId][] = [];

  const step = (): boolean => {
    if (--budget.left < 0) return false;
    const p = pool.find((id) => !used.has(id));
    if (p === undefined) return true;
    used.add(p);
    const pp = points.get(p)!;
    const candidates = pool
      .filter((id) => !used.has(id))
      .map((id, idx) => ({ id, idx, gap: Math.abs(points.get(id)! - pp), rematch: played.has(pairKey(p, id)), apart: !shareSlot(availability, p, id) }))
      .filter((c) => allowRematch || !c.rematch)
      .sort((x, y) => Number(x.rematch) - Number(y.rematch) || x.gap - y.gap || Number(x.apart) - Number(y.apart) || x.idx - y.idx);
    for (const c of candidates) {
      used.add(c.id);
      out.push([p, c.id]);
      if (step()) return true;
      out.pop();
      used.delete(c.id);
      if (budget.left < 0) break;
    }
    used.delete(p);
    return false;
  };

  return step() ? out : null;
}

/** ¿Comparten al menos un bloque de horario? Sin datos de disponibilidad, no cambia nada. */
function shareSlot(availability: ReadonlyMap<PlayerId, readonly number[]> | undefined, a: PlayerId, b: PlayerId): boolean {
  if (!availability) return true;
  const mine = availability.get(a);
  const theirs = availability.get(b);
  if (!mine?.length || !theirs?.length) return false;
  const set = new Set(theirs);
  return mine.some((t) => set.has(t));
}

/**
 * Mejora por horario después de emparejar: intercambia rivales entre dos mesas si así más mesas comparten horario,
 * sin revanchas nuevas y sin alejar a nadie en puntos (ni la suma ni la mayor diferencia de las dos mesas empeoran).
 */
function improveBySlots(
  pairs: [PlayerId, PlayerId][],
  played: Set<string>,
  points: Map<PlayerId, number>,
  availability: ReadonlyMap<PlayerId, readonly number[]>,
): [PlayerId, PlayerId][] {
  const out = pairs.map((p) => [...p] as [PlayerId, PlayerId]);
  const gap = (a: PlayerId, b: PlayerId) => Math.abs(points.get(a)! - points.get(b)!);
  const rem = (a: PlayerId, b: PlayerId) => (played.has(pairKey(a, b)) ? 1 : 0);
  const share = (a: PlayerId, b: PlayerId) => (shareSlot(availability, a, b) ? 1 : 0);
  for (let pass = 0, changed = true; changed && pass < 50; pass++) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const [a, b] = out[i]!;
        const [c, d] = out[j]!;
        const before = { share: share(a, b) + share(c, d), gap: gap(a, b) + gap(c, d), max: Math.max(gap(a, b), gap(c, d)), rem: rem(a, b) + rem(c, d) };
        for (const [x, y] of [[[a, c], [b, d]], [[a, d], [b, c]]] as [[PlayerId, PlayerId], [PlayerId, PlayerId]][]) {
          const after = { share: share(...x) + share(...y), gap: gap(...x) + gap(...y), max: Math.max(gap(...x), gap(...y)), rem: rem(...x) + rem(...y) };
          if (after.share > before.share && after.rem <= before.rem && after.gap <= before.gap && after.max <= before.max) {
            out[i] = x;
            out[j] = y;
            changed = true;
            break;
          }
        }
      }
    }
  }
  return out;
}
