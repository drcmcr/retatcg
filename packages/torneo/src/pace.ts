import { eliminationRounds } from "./structure";

/**
 * Ritmo del torneo: cuándo se juega cada ronda.
 * - en_vivo: una sesión, rondas cronometradas (TIMING).
 * - jornadas: sesiones con fecha y hora; cada una corre como en vivo.
 * - ventana: cada ronda tiene un plazo y cada mesa juega cuando le convenga.
 */
export type Pace =
  | { kind: "en_vivo" }
  | { kind: "jornadas"; sessions: readonly Session[] }
  | {
      kind: "ventana";
      windowHours: number;
      /**
       * Ronda diaria a hora fija: cada ronda sale a la hora de inicio del torneo y cierra a esa misma hora
       * del día siguiente; nada se adelanta aunque todas las mesas terminen antes.
       */
      fixed?: boolean;
      /**
       * Hora base de cada ronda, "HH:MM" en hora del centro de México. Con ella, cada mesa sale con hora:
       * la primera que los dos marcaron en su disponibilidad o, si no coinciden, esta.
       */
      playAt?: string;
    };

export interface Session {
  /** Inicio de la jornada (ms desde epoch). */
  startsAt: number;
  /** Rondas que se juegan en esta jornada (1 = primera del suizo). El top cut sigue la numeración. */
  rounds: readonly number[];
}

export const SESSIONS = {
  /** El check-in de cada jornada abre antes de su inicio; sin check-in, el jugador queda fuera del torneo. */
  checkInOpensBefore: 30,
  /** Recordatorios antes de cada jornada, en minutos. */
  remindersBefore: [24 * 60, 60],
} as const;

export const WINDOW = {
  defaultHours: 24,
  options: [24, 48],
  /** Bloques de disponibilidad. */
  slotMinutes: 60,
  reminderBefore: 15,
  /** Aviso a las mesas que siguen sin jugar cuando faltan estas horas para el cierre. */
  deadlineReminderHours: 6,
  /** Tolerancia para presentarse a la hora acordada. */
  tableTolerance: 10,
  /** Tiempo del rival para confirmar un reporte. */
  autoConfirm: 60,
  /** Extensión máxima que el organizador puede dar a una mesa. */
  maxExtensionHours: 24,
  /** Hora fija: si una ronda sale tarde (p. ej. por mesas sin resultado), cierra en el siguiente horario que deje al menos estas horas. */
  fixedMinHours: 12,
  /** Mesa sin resultado al cierre con los dos activos: tiempo para que cada jugador diga qué pasó. */
  answerMinutes: 60,
  /** Hora fijada: no antes de esto tras emparejar, para que el aviso alcance a llegar. */
  scheduleLeadMinutes: 60,
  /** La hora base cuenta si faltan al menos estos minutos al emparejar. */
  baseLeadMinutes: 30,
  /** "Estoy en la mesa" cuenta para la hora fijada si se tocó desde estos minutos antes. */
  checkinEarlyMinutes: 30,
} as const;

const HOUR = 3_600_000;

/** Fecha límite de una ronda por ventana, con la extensión que el organizador haya dado a esa mesa. */
export function roundDeadline(openedAt: number, windowHours: number, extensionHours = 0): number {
  if (extensionHours < 0 || extensionHours > WINDOW.maxExtensionHours) {
    throw new Error(`La extensión debe estar entre 0 y ${WINDOW.maxExtensionHours} horas.`);
  }
  return openedAt + (windowHours + extensionHours) * HOUR;
}

/**
 * Primer bloque de disponibilidad en común. Cada bloque se identifica por su hora de inicio (ms).
 * Solo cuentan bloques que empiezan a partir de `now` y terminan antes del cierre.
 */
export function firstCommonSlot(
  a: readonly number[],
  b: readonly number[],
  now: number,
  deadline: number,
  slotMs: number = WINDOW.slotMinutes * 60_000,
): number | null {
  const theirs = new Set(b);
  const common = a.filter((t) => theirs.has(t) && t >= now && t + slotMs <= deadline).sort((x, y) => x - y);
  return common[0] ?? null;
}

export interface WindowActivity {
  /** Marcó al menos un bloque de disponibilidad dentro del plazo. */
  markedAvailability: boolean;
  /** Propuso o aceptó un horario. */
  proposedOrAccepted: boolean;
  /** Hizo check-in a la hora acordada. */
  checkedInAtAgreedTime: boolean;
}

/** "Activo" según el registro de la app. Si ya había hora acordada, solo cuenta haber llegado a ella. */
export function isActive(x: WindowActivity, agreedTimeSet: boolean): boolean {
  if (agreedTimeSet) return x.checkedInAtAgreedTime;
  return x.markedAvailability || x.proposedOrAccepted || x.checkedInAtAgreedTime;
}

export type WindowResolution = "reportado" | "victoria_a" | "victoria_b" | "derrota_doble" | "juez";

/** Qué pasa con una mesa cuando vence el plazo de la ronda. */
export function resolveAtDeadline(t: {
  confirmed: boolean;
  /** Uno ya reportó y el rival no alcanzó a confirmar: vale el marcador reportado. */
  reported?: boolean;
  disputeOpen: boolean;
  agreedTimeSet: boolean;
  a: WindowActivity;
  b: WindowActivity;
}): WindowResolution {
  if (t.disputeOpen) return "juez";
  if (t.confirmed || t.reported) return "reportado";
  const a = isActive(t.a, t.agreedTimeSet);
  const b = isActive(t.b, t.agreedTimeSet);
  if (a && !b) return "victoria_a";
  if (b && !a) return "victoria_b";
  if (!a && !b) return "derrota_doble";
  return "juez"; // los dos estuvieron activos y aun así no jugaron
}

export type TableStatus = "sin_coordinar" | "agendada" | "jugando" | "por_confirmar" | "disputa" | "confirmada";

/** La ronda puede cerrarse antes del plazo cuando todas las mesas están confirmadas. */
export function canCloseEarly(statuses: readonly TableStatus[]): boolean {
  return statuses.length > 0 && statuses.every((s) => s === "confirmada");
}

/** En una llave de eliminación, a qué mesa y lado de la siguiente ronda pasa el ganador. Permite avanzar mesa por mesa. */
export function bracketFeed(table: number): { table: number; side: "a" | "b" } {
  if (table < 1) throw new Error("Las mesas empiezan en 1.");
  return { table: Math.ceil(table / 2), side: table % 2 === 1 ? "a" : "b" };
}

/** Días que dura un torneo por ventana en el peor caso (todas las rondas usan su plazo completo). */
export function estimateWindowDays(d: { swissRounds: number; topCut: number; windowHours: number }): number {
  const rounds = d.swissRounds + (d.topCut >= 2 ? eliminationRounds(d.topCut) : 0);
  return (rounds * d.windowHours) / 24;
}

/** Revisa el calendario de jornadas: cada ronda en exactamente una jornada, y las jornadas en orden. */
export function validateSessions(sessions: readonly Session[], totalRounds: number): string[] {
  const errors: string[] = [];
  const seen = new Map<number, number>();
  sessions.forEach((s, i) => {
    if (i > 0 && s.startsAt <= sessions[i - 1]!.startsAt) errors.push(`La jornada ${i + 1} empieza antes que la anterior.`);
    for (const r of s.rounds) seen.set(r, (seen.get(r) ?? 0) + 1);
  });
  let last = 0;
  for (const s of sessions) {
    for (const r of [...s.rounds].sort((x, y) => x - y)) {
      if (r < last) errors.push(`La ronda ${r} va en una jornada posterior a la ronda ${last}.`);
      last = Math.max(last, r);
    }
  }
  for (let r = 1; r <= totalRounds; r++) {
    const n = seen.get(r) ?? 0;
    if (n === 0) errors.push(`La ronda ${r} no está en ninguna jornada.`);
    if (n > 1) errors.push(`La ronda ${r} está en más de una jornada.`);
  }
  return errors;
}

/**
 * Completa el calendario: las rondas que van después de la última asignada (el top cut o los play offs)
 * se juegan en la última jornada. Las rondas que faltan en medio no se inventan: las marca validateSessions.
 */
export function completeSessions<S extends { rounds: readonly number[] }>(sessions: readonly S[], totalRounds: number): S[] {
  if (!sessions.length) return [];
  const last = Math.max(0, ...sessions.flatMap((s) => s.rounds));
  const extra: number[] = [];
  for (let r = last + 1; r <= totalRounds; r++) extra.push(r);
  if (!extra.length) return sessions.map((s) => ({ ...s, rounds: [...s.rounds] }));
  return sessions.map((s, i) => (i === sessions.length - 1 ? { ...s, rounds: [...s.rounds, ...extra] } : { ...s, rounds: [...s.rounds] }));
}

/**
 * Hora fija: cierre de una ronda que sale en `releasedAt`. Los cierres caen siempre en la hora de inicio del
 * torneo (inicio + n plazos); se toma el primero que deje al menos `WINDOW.fixedMinHours` para jugar.
 */
export function fixedRoundDeadline(startsAt: number, windowHours: number, releasedAt: number, minHours: number = WINDOW.fixedMinHours): number {
  const step = windowHours * HOUR;
  const earliest = releasedAt + minHours * HOUR;
  const n = Math.max(1, Math.ceil((earliest - startsAt) / step));
  return startsAt + n * step;
}

/** ¿Ya puede salir la siguiente ronda por ventana? Con hora fija, nunca antes del cierre de la ronda. */
export function canReleaseNextRound(t: { fixed: boolean; allConfirmed: boolean; now: number; roundEndsAt: number }): boolean {
  if (!t.allConfirmed) return false;
  return !t.fixed || t.now >= t.roundEndsAt;
}

/** Lo que dice cada jugador de una mesa que llegó al cierre sin resultado (los dos estuvieron activos). */
export type UnplayedAnswer = "gane" | "perdi" | "no_jugamos";

export interface UnplayedResolution {
  /** Quién se lleva la mesa; "empate" solo en suizo. */
  outcome: "a" | "b" | "empate";
  /** Se contradijeron: el resultado es provisional y el juez lo revisa después (puede sancionar, no cambiarlo). */
  review: boolean;
  /** De dónde salió el resultado. */
  how: "acuerdo" | "uno_respondio" | "sin_respuesta" | "contradiccion";
}

/**
 * Mesa sin resultado al cierre: se decide con lo que respondan en `WINDOW.answerMinutes`.
 * - Coinciden → ese resultado. Responde solo uno → cuenta lo que dijo.
 * - Nadie dice quién ganó (no responden o "no jugamos") → empate en suizo; en top pasa el mejor sembrado.
 * - Se contradicen (incluye "gané" contra "no jugamos") → empate provisional en suizo o mejor sembrado en top,
 *   y revisión del juez. Ninguna salida premia no jugar: por eso no se usa la tabla en el suizo.
 */
export function resolveUnplayed(t: { stage: "swiss" | "top"; a: UnplayedAnswer | null; b: UnplayedAnswer | null; betterSeed: "a" | "b" }): UnplayedResolution {
  const claim = (side: "a" | "b", x: UnplayedAnswer | null): "a" | "b" | "none" | null =>
    x === null ? null : x === "no_jugamos" ? "none" : x === "gane" ? side : side === "a" ? "b" : "a";
  const ca = claim("a", t.a);
  const cb = claim("b", t.b);
  const fallback = t.stage === "top" ? t.betterSeed : "empate";
  // Responde solo uno: cuenta lo que dijo.
  if (ca === null || cb === null) {
    const one = ca ?? cb;
    if (one === null || one === "none") return { outcome: fallback, review: false, how: one === null ? "sin_respuesta" : "uno_respondio" };
    return { outcome: one, review: false, how: "uno_respondio" };
  }
  if (ca === cb) return ca === "none" ? { outcome: fallback, review: false, how: "acuerdo" } : { outcome: ca, review: false, how: "acuerdo" };
  return { outcome: fallback, review: true, how: "contradiccion" };
}

// ───────── Hora fijada por mesa ─────────

/** Desfase de la hora del centro de México (sin horario de verano desde 2022). */
export const MX_OFFSET_MINUTES = -360;

/** Valida "HH:MM" (00:00 a 23:59). */
export function parsePlayAt(hhmm: string): { h: number; m: number } | null {
  const x = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  return x ? { h: Number(x[1]), m: Number(x[2]) } : null;
}

/** La primera vez que el reloj de México marca `hhmm` a partir de `after` (inclusive). */
export function nextLocalTime(after: number, hhmm: string, offsetMinutes: number = MX_OFFSET_MINUTES): number {
  const t = parsePlayAt(hhmm);
  if (!t) throw new Error(`Hora no válida: ${hhmm}. Usa HH:MM.`);
  const local = after + offsetMinutes * 60_000;
  const day = Math.floor(local / 86_400_000) * 86_400_000;
  let at = day + (t.h * 60 + t.m) * 60_000 - offsetMinutes * 60_000;
  if (at < after) at += 86_400_000;
  return at;
}

export interface MatchTimeInput {
  /** Disponibilidad de cada jugador (inicio de bloque, ms). */
  a: readonly number[];
  b: readonly number[];
  /** Cuándo salió la mesa (ms). */
  pairedAt: number;
  /** Cierre de la ronda (ms). */
  deadline: number;
  /** Hora base del torneo, "HH:MM". */
  playAt: string;
  offsetMinutes?: number;
}

export type MatchTime = { at: number; source: "comun" | "base" };

/**
 * Hora de una mesa: el primer bloque que los dos marcaron (desde una hora después de emparejar y que termine
 * antes del cierre); si no hay, la hora base (con al menos media hora de aviso). Si la hora base no cabe en la ronda,
 * la última hora en punto que sí cabe.
 */
export function pickMatchTime(i: MatchTimeInput): MatchTime {
  const slot = WINDOW.slotMinutes * 60_000;
  const from = i.pairedAt + WINDOW.scheduleLeadMinutes * 60_000;
  const common = firstCommonSlot(i.a, i.b, from, i.deadline, slot);
  if (common !== null) return { at: common, source: "comun" };
  // La hora base ya es conocida desde que se inscribieron: basta con media hora de aviso.
  let at = nextLocalTime(i.pairedAt + WINDOW.baseLeadMinutes * 60_000, i.playAt, i.offsetMinutes);
  if (at + slot > i.deadline) at = Math.floor((i.deadline - slot) / slot) * slot; // la última hora en punto que cabe
  return { at, source: "base" };
}

/** ¿El "Estoy en la mesa" cuenta para la hora fijada? Desde 30 min antes y hasta la tolerancia después. */
export function checkedInOnTime(checkinAt: number | null, scheduledAt: number | null): boolean {
  if (checkinAt === null) return false;
  if (scheduledAt === null) return true;
  return checkinAt >= scheduledAt - WINDOW.checkinEarlyMinutes * 60_000 && checkinAt <= scheduledAt + WINDOW.tableTolerance * 60_000;
}
