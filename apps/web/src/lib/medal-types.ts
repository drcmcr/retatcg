// Tipos y textos de medallas compartidos por servidor y cliente.
import { medalTitle, TIER_LABEL, type MedalSpec, type MedalTier } from "@reta/torneo";

export type UserMedal = {
  id: string;
  kind: "torneo" | "temporada" | "reclutador";
  tournament_id: string | null;
  season_id: number | null;
  tier: MedalTier;
  name: string;
  subtitle: string | null;
  placement: number | null;
  edition: number | null;
  total: number | null;
  spec: MedalSpec;
  earned_at: string;
};

export type MedalTitle = { text: string; spec: MedalSpec | null; legacy?: string | null };

export const MEDAL_COLS = "id,kind,tournament_id,season_id,tier,name,subtitle,placement,edition,total,spec,earned_at";

/** "Campeón", "Top 4" o "Participante". */
export function tierText(m: Pick<UserMedal, "tier" | "spec">): string {
  return m.tier === "top" && m.spec.top ? `Top ${m.spec.top}` : TIER_LABEL[m.tier];
}

/** "Nº 003 de 014". */
export function editionText(m: Pick<UserMedal, "edition" | "total">): string | null {
  if (!m.edition || !m.total) return null;
  const p = (n: number) => String(n).padStart(3, "0");
  return `Nº ${p(m.edition)} de ${p(m.total)}`;
}

export function titleFromMedal(m: UserMedal, form: string | null): string | null {
  return medalTitle(m.tier, m.spec.top, m.name, form === "b" ? "b" : "a");
}

const TIER_RANK: Record<MedalTier, number> = { campeon: 3, top: 2, participante: 1 };
const CAT_RANK: Record<string, number> = { casual: 0, comunitario: 1, clasificatorio: 2, mayor: 3 };

/** Mejores medallas primero: lugar, luego especiales y categoría, luego las más recientes. */
export function bestFirst(list: readonly UserMedal[]): UserMedal[] {
  const score = (m: UserMedal) => TIER_RANK[m.tier] * 100 + (m.spec.special ? 10 : 0) + (CAT_RANK[m.spec.category ?? ""] ?? 0);
  return [...list].sort((a, b) => score(b) - score(a) || b.earned_at.localeCompare(a.earned_at));
}
