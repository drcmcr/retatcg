// Medallas de torneo: cada torneo da su medalla. La base dice la categoría, la gema el torneo y el acabado el lugar.
// Reglas acordadas en la especificación de medallas (diciembre 2026). La base de datos y el servidor aplican estas mismas reglas.
import type { TournamentCategory } from "./types";

export const MEDAL_GEMS = ["circulo", "triangulo", "rombo", "hexagono", "cuadrado"] as const;
export type MedalGem = (typeof MEDAL_GEMS)[number];
export const MEDAL_COLORS = ["lima", "cian", "violeta", "blanco"] as const;
export type MedalColor = (typeof MEDAL_COLORS)[number];
/** Degradados de campeón: lima → cian, cian → violeta claro e isotipo completo. Nunca lima directo a violeta. */
export const MEDAL_GRADIENTS = ["lc", "cv", "iso"] as const;
export type MedalGradient = (typeof MEDAL_GRADIENTS)[number];
export const GRADIENT_START: Record<MedalGradient, MedalColor> = { lc: "lima", cv: "cian", iso: "lima" };

export type MedalTier = "campeon" | "top" | "participante";
export type MedalBase = "cuadrado" | "rombo" | "hexagono" | "estrella4" | "estrelladoble";
export type MedalGems = "una" | "dos" | "constelacion";
export type MedalKind = "torneo" | "temporada" | "reclutador";

/** La categoría decide la base: entre más importante el torneo, más vistosa la medalla. */
export const CATEGORY_BASE: Record<TournamentCategory, MedalBase> = {
  casual: "cuadrado",
  comunitario: "rombo",
  clasificatorio: "hexagono",
  mayor: "estrella4",
};
export const CATEGORY_ORDER: readonly TournamentCategory[] = ["casual", "comunitario", "clasificatorio", "mayor"];

export interface MedalConfig {
  gem: MedalGem;
  color: MedalColor;
  gradient: MedalGradient;
  /** Solo especiales: los dos colores del listón. */
  ribbon?: [MedalColor, MedalColor] | null;
}

/** Lo que se dibuja: se guarda con cada medalla entregada para que no cambie si después se edita el torneo. */
export interface MedalSpec {
  kind: MedalKind;
  category: TournamentCategory | null;
  special: boolean;
  base: MedalBase;
  gems: MedalGems;
  gem: MedalGem;
  color: MedalColor;
  gradient: MedalGradient;
  ribbon: [MedalColor, MedalColor] | null;
  tier: MedalTier;
  /** Tamaño del top con el que se entregó (para el título "Top 4"). */
  top: number;
  /** Excepción de especiales anunciadas así (Copa Pioneros): el top lleva holográfico en lugar de metálico. */
  holoTop?: boolean;
}

/** Estructura por categoría. Las especiales llevan estrella doble, listón y constelación. */
export function medalStructure(category: TournamentCategory, special: boolean): { base: MedalBase; gems: MedalGems; ribbon: boolean } {
  if (special) return { base: "estrelladoble", gems: "constelacion", ribbon: true };
  const base = CATEGORY_BASE[category];
  const gems: MedalGems = category === "clasificatorio" || category === "mayor" ? "dos" : "una";
  return { base, gems, ribbon: false };
}

/** Cuántos reciben la medalla Top: crece con el torneo. Las especiales pueden fijarlo (p. ej. top 4 anunciado). */
export function medalTopSize(finishers: number, override?: number | null): number {
  if (override && override >= 2) return override;
  if (finishers >= 16) return 8;
  if (finishers >= 8) return 4;
  return 2;
}

/**
 * Medalla según el lugar entre quienes terminaron (1 = campeón). Los casuales solo dan participante.
 * Quien abandona o es expulsado no está en la lista: no recibe medalla.
 */
export function medalTier(position: number, finishers: number, category: TournamentCategory, special = false, topOverride?: number | null): MedalTier {
  if (position < 1 || position > finishers) throw new Error("Lugar fuera de la lista de quienes terminaron.");
  if (category === "casual" && !special) return "participante";
  if (position === 1) return "campeon";
  if (position <= medalTopSize(finishers, special ? topOverride : null)) return "top";
  return "participante";
}

export interface UsedCombo { gem: MedalGem; color: MedalColor }

/** Errores de la medalla que eligió el organizador (vacío = válida). */
export function validateMedalConfig(cfg: Partial<MedalConfig>, category: TournamentCategory, special: boolean, used: readonly UsedCombo[] = []): string[] {
  const errs: string[] = [];
  if (!MEDAL_GRADIENTS.includes(cfg.gradient as MedalGradient)) errs.push("Elige el degradado de campeón.");
  if (special) {
    const r = cfg.ribbon;
    if (!r || r.length !== 2 || !r.every((c) => MEDAL_COLORS.includes(c)) || r[0] === r[1]) errs.push("Elige dos colores distintos para el listón.");
    return errs;
  }
  if (!MEDAL_GEMS.includes(cfg.gem as MedalGem)) errs.push("Elige la forma de la gema.");
  if (!MEDAL_COLORS.includes(cfg.color as MedalColor)) errs.push("Elige el color de la gema.");
  if (errs.length) return errs;
  if (cfg.gem === CATEGORY_BASE[category]) errs.push("La gema no puede tener la misma forma que la base de la medalla.");
  if (GRADIENT_START[cfg.gradient!] === cfg.color) errs.push("La gema no puede ser del color con el que empieza el degradado de campeón.");
  if (used.some((u) => u.gem === cfg.gem && u.color === cfg.color)) errs.push("Esa gema ya la usa otro torneo de esta categoría en la temporada.");
  return errs;
}

/** Una medalla válida para un torneo que no eligió la suya. */
export function defaultMedalConfig(category: TournamentCategory, special: boolean, used: readonly UsedCombo[] = []): MedalConfig {
  if (special) return { gem: "circulo", color: "blanco", gradient: "iso", ribbon: ["lima", "cian"] };
  for (const gem of MEDAL_GEMS) {
    for (const color of MEDAL_COLORS) {
      for (const gradient of MEDAL_GRADIENTS) {
        const cfg = { gem, color, gradient };
        if (validateMedalConfig(cfg, category, false, used).length === 0) return cfg;
      }
    }
  }
  // Se acabaron las combinaciones de la temporada: se permite repetir.
  return validateMedalConfig({ gem: "circulo", color: "blanco", gradient: "lc" }, category, false).length === 0
    ? { gem: "circulo", color: "blanco", gradient: "lc" }
    : { gem: "triangulo", color: "blanco", gradient: "lc" };
}

export function tournamentMedalSpec(category: TournamentCategory, special: boolean, cfg: MedalConfig, tier: MedalTier, top: number, holoTop = false): MedalSpec {
  const s = medalStructure(category, special);
  return {
    kind: "torneo", category, special, base: s.base, gems: s.gems,
    gem: cfg.gem, color: cfg.color, gradient: cfg.gradient,
    ribbon: s.ribbon ? (cfg.ribbon ?? ["lima", "cian"]) : null, tier, top,
    ...(special && holoTop ? { holoTop: true } : {}),
  };
}

// ── Temporada y Reclutador ──

/** Medalla de temporada por el rango más alto que alcanzó (índice de RANKS). */
export function seasonMedalTier(highestRankIndex: number): MedalTier {
  if (highestRankIndex >= 5) return "campeon"; // Maestro Cazador o Leyenda
  if (highestRankIndex >= 3) return "top"; // Cazador o Cazador Experto
  return "participante";
}
export const SEASON_MEDAL: MedalConfig = { gem: "circulo", color: "blanco", gradient: "iso", ribbon: ["cian", "violeta"] };
export function seasonMedalSpec(tier: MedalTier): MedalSpec {
  return { kind: "temporada", category: null, special: true, base: "estrelladoble", gems: "una", gem: "circulo", color: "blanco", gradient: "iso", ribbon: ["cian", "violeta"], tier, top: 0 };
}

export const RECRUITER_TIER: Record<string, MedalTier> = { reclutador5: "campeon", reclutador3: "top", reclutador1: "participante" };
export function recruiterMedalSpec(tier: MedalTier): MedalSpec {
  return { kind: "reclutador", category: null, special: true, base: "estrelladoble", gems: "una", gem: "hexagono", color: "lima", gradient: "cv", ribbon: ["lima", "blanco"], tier, top: 0 };
}

// ── Requisitos y Final de Temporada ──

export interface EarnedMedal { kind: MedalKind; tier: MedalTier; category: TournamentCategory | null; seasonId?: number | null }

/** Medallas Top (campeón o top) de torneos de cierta categoría o superior. */
export function countTopMedals(medals: readonly EarnedMedal[], minCategory: TournamentCategory = "comunitario"): number {
  const min = CATEGORY_ORDER.indexOf(minCategory);
  return medals.filter((m) => m.kind === "torneo" && m.tier !== "participante" && m.category !== null && CATEGORY_ORDER.indexOf(m.category) >= min).length;
}

export interface EntryRequirement {
  /** Índice de rango mínimo (RANKS), o null. */
  minRank: number | null;
  /** Medallas Top de la temporada, o null. */
  medals: { count: number; minCategory: TournamentCategory } | null;
}

/** Entra quien cumple cualquiera de los requisitos que tenga el torneo. Sin requisitos entra cualquiera. */
export function meetsRequirement(req: EntryRequirement, player: { rankIndex: number; seasonMedals: readonly EarnedMedal[] }): boolean {
  const checks: boolean[] = [];
  if (req.minRank !== null && req.minRank > 0) checks.push(player.rankIndex >= req.minRank);
  if (req.medals && req.medals.count > 0) checks.push(countTopMedals(player.seasonMedals, req.medals.minCategory) >= req.medals.count);
  return checks.length === 0 || checks.some(Boolean);
}

/** Invitación a la Final de Temporada: rango Cazador Experto o 3 medallas Top de comunitario o superior. */
export const FINAL_INVITE: EntryRequirement = { minRank: 4, medals: { count: 3, minCategory: "comunitario" } };

// ── Títulos ──

/** Título que da una medalla: solo campeón y top. El campeón tiene forma alternativa (Campeona). */
export function medalTitle(tier: MedalTier, top: number, name: string, form: "a" | "b" = "a"): string | null {
  if (tier === "campeon") return `${form === "b" ? "Campeona" : "Campeón"} · ${name}`;
  if (tier === "top") return `Top ${top} · ${name}`;
  return null;
}

export const TIER_LABEL: Record<MedalTier, string> = { campeon: "Campeón", top: "Top", participante: "Participante" };
export const TIER_MARKS: Record<MedalTier, number> = { campeon: 3, top: 2, participante: 1 };
