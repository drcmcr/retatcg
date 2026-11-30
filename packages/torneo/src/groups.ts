import { firstEliminationRound } from "./elimination";
import { eliminationRounds } from "./structure";
import type { Pairing, PlayerId } from "./types";

/**
 * Grupos y play offs.
 * - Fase de grupos: los jugadores se reparten en grupos y cada uno juega contra todos los de su grupo.
 * - Play offs: pasan los mejores de cada grupo a eliminación directa, cruzados para que dos del mismo
 *   grupo no se encuentren en la primera ronda.
 */
export const GROUPS = {
  minGroups: 2,
  maxGroups: 8,
  minAdvance: 1,
  maxAdvance: 4,
  /** Un grupo necesita al menos 3 jugadores para que la fase tenga sentido. */
  minPerGroup: 3,
} as const;

/**
 * Grupos que de verdad se arman con los jugadores presentes: los que pidió el organizador,
 * salvo que no alcancen para 3 por grupo (entonces menos grupos, mínimo 1).
 */
export function effectiveGroups(players: number, requested: number): number {
  return Math.max(1, Math.min(requested, Math.floor(players / GROUPS.minPerGroup)));
}

/** Letra del grupo: 0 → A, 1 → B… */
export function groupLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

/**
 * Reparte a los jugadores en grupos "en serpiente" (A B C D D C B A A B…): con la lista en orden de
 * siembra, cada grupo recibe un reparto parejo de fuertes y débiles, y los tamaños difieren a lo más en 1.
 */
export function assignGroups(seeded: readonly PlayerId[], groups: number): PlayerId[][] {
  if (groups < 1) throw new Error("Se necesita al menos un grupo.");
  const out: PlayerId[][] = Array.from({ length: groups }, () => []);
  seeded.forEach((p, i) => {
    const lap = Math.floor(i / groups);
    const pos = i % groups;
    out[lap % 2 === 0 ? pos : groups - 1 - pos]!.push(p);
  });
  return out;
}

/** Rondas que necesita un grupo para que todos jueguen contra todos (con número impar hay un bye por ronda). */
export function groupRoundCount(size: number): number {
  if (size < 2) return 0;
  return size % 2 === 0 ? size - 1 : size;
}

/** Rondas de la fase de grupos: las del grupo más grande. */
export function groupStageRounds(players: number, groups: number): number {
  return groupRoundCount(Math.ceil(players / Math.max(1, groups)));
}

/** Rondas totales planeadas: fase de grupos + play offs. */
export function groupsPlannedRounds(players: number, groups: number, advance: number): number {
  return groupStageRounds(players, groups) + eliminationRounds(Math.min(players, groups * advance));
}

/**
 * Emparejamientos de una ronda de todos contra todos (método del círculo). `round` empieza en 1.
 * Cada par de jugadores se encuentra exactamente una vez en groupRoundCount(size) rondas.
 * Con número impar, a quien le toca el hueco recibe bye (b = null).
 */
export function roundRobinRound(group: readonly PlayerId[], round: number): { a: PlayerId; b: PlayerId | null }[] {
  const total = groupRoundCount(group.length);
  if (round < 1 || round > total) return [];
  const slots: (PlayerId | null)[] = group.length % 2 === 0 ? [...group] : [...group, null];
  const n = slots.length;
  // Fijo el primero y giro el resto (round - 1) posiciones.
  const rest = slots.slice(1);
  const k = (round - 1) % rest.length;
  const turned = [slots[0]!, ...rest.slice(rest.length - k), ...rest.slice(0, rest.length - k)];
  const out: { a: PlayerId; b: PlayerId | null }[] = [];
  for (let i = 0; i < n / 2; i++) {
    const x = turned[i] ?? null, y = turned[n - 1 - i] ?? null;
    if (x === null && y === null) continue;
    // Alterna quién va primero para que nadie sea siempre "a".
    const flip = (round + i) % 2 === 1;
    if (x === null) out.push({ a: y!, b: null });
    else if (y === null) out.push({ a: x, b: null });
    else out.push(flip ? { a: y, b: x } : { a: x, b: y });
  }
  return out;
}

/** Una ronda de la fase de grupos completa: los grupos uno tras otro, mesas numeradas de corrido. */
export function groupStageRound(groups: readonly (readonly PlayerId[])[], round: number): (Pairing & { group: number })[] {
  const out: (Pairing & { group: number })[] = [];
  groups.forEach((g, gi) => {
    for (const p of roundRobinRound(g, round)) out.push({ table: 0, a: p.a, b: p.b, group: gi });
  });
  // Primero las mesas que se juegan; los byes al final.
  out.sort((x, y) => Number(x.b === null) - Number(y.b === null));
  return out.map((p, i) => ({ ...p, table: i + 1 }));
}

/**
 * Siembra de los play offs: primero todos los 1.º de grupo, luego todos los 2.º, etc.
 * `ranked[g]` = el grupo g en orden de su tabla (sin retirados). Pasan `advance` por grupo.
 */
export function playoffSeeds(ranked: readonly (readonly PlayerId[])[], advance: number): PlayerId[] {
  const seeds: PlayerId[] = [];
  for (let place = 0; place < advance; place++) {
    // En los lugares pares se recorren los grupos al revés: así el mejor 1.º no cae con el mejor 2.º.
    const order = ranked.map((_, g) => g);
    if (place % 2 === 1) order.reverse();
    for (const g of order) {
      const p = ranked[g]![place];
      if (p !== undefined) seeds.push(p);
    }
  }
  return seeds;
}

/**
 * Primera ronda de play offs. Respeta la siembra y, si dos del mismo grupo quedaran frente a frente,
 * intercambia rivales con otra mesa para evitarlo (cuando se puede).
 */
export function playoffFirstRound(ranked: readonly (readonly PlayerId[])[], advance: number): Pairing[] {
  const groupOf = new Map<PlayerId, number>();
  ranked.forEach((g, gi) => g.forEach((p) => groupOf.set(p, gi)));
  const seeds = playoffSeeds(ranked, advance);
  const pairs = firstEliminationRound(seeds).map((p) => ({ ...p }));
  const clash = (p: Pairing) => p.b !== null && groupOf.get(p.a) === groupOf.get(p.b);
  for (const p of pairs) {
    if (!clash(p)) continue;
    const other = pairs.find((q) => q !== p && q.b !== null
      && groupOf.get(q.b) !== groupOf.get(p.a) && groupOf.get(p.b!) !== groupOf.get(q.a));
    if (other) [p.b, other.b] = [other.b, p.b];
  }
  return pairs;
}

/**
 * Ronda de grupos con retiros: el calendario no cambia; quien iba a jugar contra un retirado recibe bye
 * y las mesas de dos retirados no se juegan.
 */
export function groupStageRoundActive(groups: readonly (readonly PlayerId[])[], round: number, dropped: ReadonlySet<PlayerId>): (Pairing & { group: number })[] {
  const out: (Pairing & { group: number })[] = [];
  for (const p of groupStageRound(groups, round)) {
    const a = dropped.has(p.a) ? null : p.a;
    const b = p.b === null || dropped.has(p.b) ? null : p.b;
    if (a === null && b === null) continue;
    out.push(a === null ? { ...p, a: b!, b: null } : { ...p, a, b });
  }
  out.sort((x, y) => Number(x.b === null) - Number(y.b === null));
  return out.map((p, i) => ({ ...p, table: i + 1 }));
}
