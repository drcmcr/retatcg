// Invitaciones y reconocimientos fuera de temporada (no cuentan para la Final).
//
// Regla base: se premia que la persona invitada JUEGUE, no que se registre. Un amigo invitado
// cuenta como "activo" cuando termina su primer torneo (llegó al final sin abandonar ni faltar).

/** Insignias permanentes. No son medallas de temporada: no se reinician ni cuentan para la Final. */
export const BADGES = ["reclutador1", "reclutador3", "reclutador5"] as const;
export type BadgeCode = (typeof BADGES)[number];

export const BADGE_INFO: Record<BadgeCode, { name: string; how: string }> = {
  reclutador1: { name: "Reclutador I", how: "1 amigo que invitaste terminó su primer torneo" },
  reclutador3: { name: "Reclutador II", how: "3 amigos que invitaste terminaron su primer torneo" },
  reclutador5: { name: "Reclutador III", how: "5 amigos que invitaste terminaron su primer torneo" },
};

/** Niveles de Reclutador: amigos activos necesarios para cada insignia. */
export const RECRUITER_TIERS: readonly (readonly [number, BadgeCode])[] = [
  [1, "reclutador1"],
  [3, "reclutador3"],
  [5, "reclutador5"],
];

/**
 * Diseños de insignias exclusivas de torneo. Cada diseño se usa en UN solo torneo (forma, color e ícono propios),
 * para que se distingan a simple vista. Uno nuevo se agrega aquí y en la app.
 */
export const EVENT_DESIGNS = ["fundador", "cumbre"] as const;
export type EventDesign = (typeof EVENT_DESIGNS)[number];

/** Amigos activos necesarios para inscribirse antes que los demás en torneos con inscripción prioritaria. */
export const PRIORITY_MIN_ACTIVE = 2;

/** Horas de inscripción prioritaria que puede elegir el organizador (0 = sin prioridad). */
export const PRIORITY_HOURS = [0, 24, 48] as const;

/** Días después de crear la cuenta en que todavía se puede poner el código de quien te invitó. */
export const REFERRAL_CLAIM_DAYS = 7;

/** Códigos de invitación: 6 caracteres sin los que se confunden (0/O, 1/I/L). */
export const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_LENGTH = 6;

/** Normaliza lo que escribe la persona (minúsculas, espacios, guiones). Devuelve null si no es un código válido. */
export function normalizeInviteCode(input: string | null | undefined): string | null {
  const s = (input ?? "").toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== INVITE_LENGTH) return null;
  for (const ch of s) if (!INVITE_ALPHABET.includes(ch)) return null;
  return s;
}

export type FinishStatus = "registered" | "checked_in" | "waitlist" | "dropped" | "no_show" | "removed";

/** ¿Terminó el torneo? Solo quien llegó al final con resultado; abandonar, faltar o ser retirado no cuenta. */
export function finishedTournament(status: FinishStatus, hasResult: boolean): boolean {
  return hasResult && (status === "checked_in" || status === "registered");
}

/** Insignias de Reclutador que corresponden a cierto número de amigos activos. */
export function recruiterBadges(active: number): BadgeCode[] {
  return RECRUITER_TIERS.filter(([n]) => active >= n).map(([, b]) => b);
}

/** Siguiente nivel de Reclutador: cuántos amigos activos faltan (null si ya tiene el último). */
export function nextRecruiterTier(active: number): { badge: BadgeCode; need: number; missing: number } | null {
  const next = RECRUITER_TIERS.find(([n]) => active < n);
  return next ? { badge: next[1], need: next[0], missing: next[0] - active } : null;
}

/**
 * Insignia exclusiva de un torneo: la gana quien lo termina. El número de edición sale del lugar final
 * entre quienes terminaron (el campeón tiene la Nº 1) y el total es cuántos la ganaron.
 */
export function eventEditions<T extends { placement: number }>(finishers: readonly T[]): (T & { edition: number; total: number })[] {
  const sorted = [...finishers].sort((a, b) => a.placement - b.placement);
  return sorted.map((f, i) => ({ ...f, edition: i + 1, total: sorted.length }));
}

/** Versión de la insignia exclusiva: premium para los mejores lugares (top 4 por defecto), básica para los demás. */
export type EventTier = "premium" | "base";
export const EVENT_PREMIUM_TOP = 4;
export function eventTier(placement: number, premiumTop = EVENT_PREMIUM_TOP): EventTier {
  return placement <= premiumTop ? "premium" : "base";
}

/** "Nº 001 de 014": tres cifras para que se vea como edición numerada. */
export function editionLabel(edition: number, total: number): string {
  const pad = (n: number) => String(n).padStart(3, "0");
  return `Nº ${pad(edition)} de ${pad(total)}`;
}

/** ¿Puede inscribirse durante la inscripción prioritaria? */
export function hasPriority(active: number): boolean {
  return active >= PRIORITY_MIN_ACTIVE;
}

/** Fin de la inscripción prioritaria (null si el torneo no tiene). */
export function priorityEndsAt(openedAt: Date | null, hours: number): Date | null {
  if (!openedAt || hours <= 0) return null;
  return new Date(openedAt.getTime() + hours * 3_600_000);
}
