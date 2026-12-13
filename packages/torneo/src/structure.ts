/** Rondas suizas sugeridas por número de jugadores (editable por el organizador). */
export function recommendedSwissRounds(players: number): number {
  if (players < 2) return 0;
  if (players <= 3) return players - 1;
  if (players <= 8) return 3;
  if (players <= 16) return 4;
  if (players <= 32) return 5;
  if (players <= 64) return 6;
  if (players <= 128) return 7;
  return 8;
}

/** Top cut sugerido: sin corte hasta 8, top 4 de 9 a 32, top 8 desde 33. */
export function recommendedTopCut(players: number): 0 | 4 | 8 {
  if (players <= 8) return 0;
  if (players <= 32) return 4;
  return 8;
}

/** Rondas de eliminación necesarias para un bracket de n jugadores. */
export function eliminationRounds(players: number): number {
  return players < 2 ? 0 : Math.ceil(Math.log2(players));
}

/** Tiempos por defecto, en minutos. El organizador puede cambiarlos por torneo. */
export const TIMING = {
  /** El check-in del torneo abre antes de la hora de inicio y cierra al iniciar. */
  tournamentCheckInOpensBefore: 30,
  /** Tiempo para presentarse a la mesa ("ya estoy buscando") antes de declarar no-show. */
  roundCheckIn: 5,
  /** Duración de la ronda, incluido el check-in de mesa. Una partida de Pocket dura como máximo 40 min (20 por jugador). */
  round: { bo1: 25, bo3: 50 },
  /** Tras el reporte de un jugador, el rival tiene este tiempo para confirmar o disputar; después se confirma solo. */
  autoConfirm: 5,
  /** Pausa entre que se confirma la última mesa y se publica la siguiente ronda. */
  betweenRounds: 3,
  /** Pausa entre el final del suizo y el inicio del top cut. */
  beforeTopCut: 10,
  /** Avisos al jugador que no ha llegado a su mesa, en minutos desde que empieza la ronda. */
  absentNudges: [3, 7],
  /** Minutos tras el inicio de la ronda para que quien sí llegó reclame la victoria por ausencia (configurable). */
  noShowClaim: { default: 10, min: 5, max: 30 },
  /** Segundos de espera antes de emparejar sola la siguiente ronda, para retiros y correcciones del juez. */
  autoAdvanceGrace: 60,
} as const;

export interface NoShowSituation {
  /** Inicio de la ronda (ms). */
  roundStartedAt: number;
  now: number;
  /** Minutos del torneo; null = solo el juez decide ausencias. */
  noShowMinutes: number | null;
  meCheckedIn: boolean;
  rivalCheckedIn: boolean;
  matchOpen: boolean;
  /** Tiempo que la ronda estuvo en pausa (ms): no cuenta para llegar a la mesa. */
  pausedMs?: number;
  /**
   * Por ventana con hora fijada: el tiempo corre desde esa hora, no desde el inicio de la ronda,
   * y la llegada de cada uno cuenta solo si fue desde 30 minutos antes (ver checkedInOnTime).
   */
  scheduledAt?: number | null;
  meCheckinAt?: number | null;
  rivalCheckinAt?: number | null;
}

/** ¿Puede quien sí llegó reclamar la victoria por ausencia? Solo si llegó, el rival no, y ya pasó el tiempo. */
export function canClaimNoShow(s: NoShowSituation): boolean {
  if (s.noShowMinutes === null || !s.matchOpen) return false;
  if (s.scheduledAt != null) {
    const early = s.scheduledAt - 30 * 60_000;
    const meIn = s.meCheckinAt != null && s.meCheckinAt >= early;
    const rivalIn = s.rivalCheckinAt != null && s.rivalCheckinAt >= early;
    return meIn && !rivalIn && s.now >= s.scheduledAt + s.noShowMinutes * 60_000;
  }
  if (!s.meCheckedIn || s.rivalCheckedIn) return false;
  return s.now >= s.roundStartedAt + (s.pausedMs ?? 0) + s.noShowMinutes * 60_000;
}

export interface AutoAdvanceSituation {
  enabled: boolean;
  /** Ritmo: en ventana la ronda avanza por plazo, no por esta regla. */
  pace: "en_vivo" | "jornadas" | "ventana";
  allConfirmed: boolean;
  /** Cuándo se confirmó la última mesa (ms); null si aún falta alguna. */
  readyAt: number | null;
  now: number;
  openCases: number;
  paused: boolean;
  /** El staff detuvo el avance automático de esta ronda. */
  held: boolean;
  /** Por jornadas: la siguiente ronda es de la misma jornada (si no, espera a su fecha y al staff). */
  nextInSameSession: boolean;
  /** La ronda que acaba de terminar es la final: lo que sigue es cerrar el torneo, no otra ronda. */
  isFinal?: boolean;
}

/** ¿Se empareja sola la siguiente ronda? Espera un minuto y nunca con casos abiertos, pausa o freno del staff. */
export function autoAdvanceDue(s: AutoAdvanceSituation): boolean {
  if (!s.enabled || s.pace === "ventana" || !s.allConfirmed || s.readyAt === null) return false;
  if (s.openCases > 0 || s.paused || s.held) return false;
  // Por jornadas no salta a otra fecha; después de la final no hay otra fecha: el torneo se cierra solo.
  if (s.pace === "jornadas" && !s.nextInSameSession && !s.isFinal) return false;
  return s.now >= s.readyAt + TIMING.autoAdvanceGrace * 1000;
}

export interface DurationInput {
  players: number;
  swissBestOf: 1 | 3;
  /** 0 = sin top cut. */
  topCut: number;
  topCutBestOf: 1 | 3;
}

/** Duración estimada en minutos (peor caso razonable: cada ronda agota su tiempo). */
export function estimateTournamentMinutes(d: DurationInput): number {
  const swiss = recommendedSwissRounds(d.players);
  const swissRound = (d.swissBestOf === 1 ? TIMING.round.bo1 : TIMING.round.bo3) + TIMING.betweenRounds;
  let total = swiss * swissRound;
  if (d.topCut >= 2) {
    const topRound = (d.topCutBestOf === 1 ? TIMING.round.bo1 : TIMING.round.bo3) + TIMING.betweenRounds;
    total += TIMING.beforeTopCut + eliminationRounds(d.topCut) * topRound;
  }
  return total;
}

/**
 * Ajuste automático al empezar (si el torneo lo tiene activado): con pocos jugadores, las rondas suizas bajan a
 * las recomendadas y el top cut al mayor tamaño que se pueda armar (potencia de 2, al menos una final de 2).
 * Nunca sube lo que puso el organizador. Solo suizo y suizo + top cut.
 */
export function adjustForPlayers(t: { format: string; swissRounds: number; topCut: number; players: number }): {
  swissRounds: number; topCut: number; changed: boolean;
} {
  if (t.format !== "swiss" && t.format !== "swiss_topcut") return { swissRounds: t.swissRounds, topCut: t.topCut, changed: false };
  const swissRounds = Math.max(1, Math.min(t.swissRounds, recommendedSwissRounds(t.players)));
  let topCut = t.topCut;
  if (t.format === "swiss_topcut" && t.topCut >= 2) {
    let size = 2;
    while (size * 2 <= Math.min(t.topCut, t.players)) size *= 2;
    topCut = t.players >= 2 ? size : 0;
  }
  return { swissRounds, topCut, changed: swissRounds !== t.swissRounds || topCut !== t.topCut };
}
