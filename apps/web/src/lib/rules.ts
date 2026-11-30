// Reglas del torneo en lenguaje simple: Info, hoja de inscripción y mesa usan la misma fuente.
import { TIMING } from "@reta/torneo";
import type { IconName } from "@/components/Icon";
import { ARCH_RULE, allowedArchetypes, describeRestrictions } from "@/lib/restrictions";

export type RuleItem = { icon: IconName; title: string; text: string };

type T = {
  format: string; swiss_rounds: number; top_cut: number; swiss_best_of: number; top_best_of: number;
  deck_policy: string; restrictions: Record<string, unknown> | null; pace: { kind: string; windowHours?: number };
  round_minutes: number | null; noshow_minutes?: number | null; auto_advance?: boolean;
};

export const bestOfText = (bo: number) => (bo === 3 ? "al mejor de 3: gana quien gane 2 partidas" : "una sola partida");

/** Regla de mazo efectiva: con restricciones, el mazo libre se declara por ronda. */
export function effectiveDeckPolicy(t: Pick<T, "deck_policy" | "restrictions">): string {
  return t.deck_policy === "libre" && describeRestrictions(t.restrictions).length ? "por_ronda" : t.deck_policy;
}

export function deckRuleText(policy: string): string {
  if (policy === "fijo") return "Un solo mazo para todo el torneo: lo declaras al inscribirte y no se cambia.";
  if (policy === "por_ronda") return "Puedes cambiar de mazo entre rondas: lo declaras antes de cada ronda. Dentro de una mesa se juega con el mismo mazo.";
  return "Mazo libre: no se declara y puedes cambiarlo entre encuentros.";
}

export function tournamentRules(t: T): RuleItem[] {
  const out: RuleItem[] = [];
  if (t.format === "single_elim") out.push({ icon: "trophy", title: "Eliminación directa", text: `Cada encuentro es ${bestOfText(t.top_best_of)}. Quien pierde, sale.` });
  else {
    out.push({ icon: "list", title: `Rondas 1 a ${t.swiss_rounds} (suizo)`, text: `Cada encuentro es ${bestOfText(t.swiss_best_of)}.` });
    if (t.format === "swiss_topcut" && t.top_cut >= 2) {
      const changes = t.top_best_of !== t.swiss_best_of;
      out.push({ icon: "trophy", title: `Top ${t.top_cut}${changes ? ": cambia el formato" : ""}`, text: `Los mejores ${t.top_cut} pasan a eliminación directa, ${bestOfText(t.top_best_of)}.` });
    }
  }
  const policy = effectiveDeckPolicy(t);
  out.push({ icon: "card", title: policy === "fijo" ? "Mazo fijo" : policy === "por_ronda" ? "Mazo por ronda" : "Mazo libre", text: deckRuleText(policy) });
  const list = allowedArchetypes(t.restrictions);
  if (list.length) out.push({ icon: "filter", title: `Solo ${list.length} mazos permitidos`, text: list.join(" · ") });
  const other = describeRestrictions(t.restrictions).filter((r) => !r.startsWith(ARCH_RULE));
  if (other.length) out.push({ icon: "ban", title: "Restricciones de mazo", text: other.join(". ") + "." });
  if (t.pace.kind === "ventana") {
    out.push({ icon: "cal", title: "Cada ronda tiene plazo", text: `${t.pace.windowHours ?? 24} horas para acordar y jugar cada encuentro.` });
  } else {
    const mins = (bo: number) => t.round_minutes ?? (bo === 3 ? TIMING.round.bo3 : TIMING.round.bo1);
    out.push({ icon: "clock", title: "Tiempo por ronda", text: `${mins(t.swiss_best_of)} minutos${t.top_cut >= 2 && t.top_best_of !== t.swiss_best_of ? ` (${mins(t.top_best_of)} en el top)` : ""}.` });
    out.push({ icon: "user", title: "Llega a tu mesa", text: t.noshow_minutes
      ? `Entra y toca "Estoy en la mesa". A los ${t.noshow_minutes} minutos sin llegar, tu rival puede quedarse con la victoria y sales del torneo.`
      : `Entra y toca "Estoy en la mesa". Si tu rival no llega, llama al juez.` });
    if (t.auto_advance !== false) out.push({ icon: "zap", title: "Rondas seguidas", text: "La siguiente ronda sale sola un minuto después de que terminan todas las mesas. Te avisamos." });
  }
  return out;
}
