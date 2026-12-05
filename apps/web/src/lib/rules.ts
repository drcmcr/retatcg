// Reglas del torneo en lenguaje simple: Info, hoja de inscripción y mesa usan la misma fuente.
import { TIMING } from "@reta/torneo";
import type { IconName } from "@/components/Icon";
import { fmtTime } from "@/lib/format";
import { ARCH_RULE, allowedArchetypes, declaresByPick, describeRestrictions } from "@/lib/restrictions";

export type RuleItem = { icon: IconName; title: string; text: string };

type T = {
  format: string; swiss_rounds: number; top_cut: number; swiss_best_of: number; top_best_of: number;
  deck_policy: string; restrictions: Record<string, unknown> | null; pace: { kind: string; windowHours?: number; fixed?: boolean };
  /** Para decir a qué hora salen las rondas con hora fija. */
  starts_at?: string | null;
  round_minutes: number | null; noshow_minutes?: number | null; auto_advance?: boolean;
  group_count?: number; group_advance?: number;
};

export const bestOfText = (bo: number) => (bo === 3 ? "al mejor de 3: gana quien gane 2 partidas" : "una sola partida");

/** ¿Mazo libre sin registro? Las restricciones se respetan por honor y las faltas se reportan al juez. */
export const reportOnly = (r: Record<string, unknown> | null | undefined) => !!(r as { reportOnly?: boolean } | null)?.reportOnly;

/** Regla de mazo efectiva: con restricciones, el mazo libre se declara por ronda (salvo "sin registro"). */
export function effectiveDeckPolicy(t: Pick<T, "deck_policy" | "restrictions">): string {
  return t.deck_policy === "libre" && describeRestrictions(t.restrictions).length && !reportOnly(t.restrictions) ? "por_ronda" : t.deck_policy;
}

export function deckRuleText(policy: string, pick = false, honor = false): string {
  if (honor && policy === "libre") return "Mazo libre: no lo registras. Respeta las restricciones: si tu rival usa una carta prohibida, repórtalo con Llamar juez y se le expulsa del torneo.";
  if (pick && policy === "fijo") return "Un solo mazo para todo el torneo: lo eliges de la lista al inscribirte, con un botón. No subes captura.";
  if (pick && policy === "por_ronda") return "Antes de cada ronda eliges tu mazo de la lista con un botón. No subes captura ni esperas revisión: todos los de la lista están aprobados.";
  if (policy === "fijo") return "Un solo mazo para todo el torneo: lo declaras al inscribirte y no se cambia.";
  if (policy === "por_ronda") return "Puedes cambiar de mazo entre rondas: lo declaras antes de cada ronda. Dentro de una mesa se juega con el mismo mazo.";
  return "Mazo libre: no se declara y puedes cambiarlo entre encuentros.";
}

export function tournamentRules(t: T): RuleItem[] {
  const out: RuleItem[] = [];
  if (t.format === "single_elim") out.push({ icon: "trophy", title: "Eliminación directa", text: `Cada encuentro es ${bestOfText(t.top_best_of)}. Quien pierde, sale.` });
  else if (t.format === "groups") {
    const g = t.group_count ?? 4, adv = t.group_advance ?? 2;
    out.push({ icon: "list", title: `Fase de grupos (${g} grupos)`, text: `Juegas contra todos los de tu grupo, ${bestOfText(t.swiss_best_of)}. Los grupos se arman al empezar, repartiendo por rango.` });
    out.push({ icon: "trophy", title: `Play offs: pasan ${adv} por grupo`, text: `Eliminación directa, ${bestOfText(t.top_best_of)}. Los 1.º de grupo se cruzan con los 2.º de otro grupo; nadie repite rival de su grupo en la primera ronda.` });
  } else {
    out.push({ icon: "list", title: `Rondas 1 a ${t.swiss_rounds} (suizo)`, text: `Cada encuentro es ${bestOfText(t.swiss_best_of)}.` });
    if (t.format === "swiss_topcut" && t.top_cut >= 2) {
      const changes = t.top_best_of !== t.swiss_best_of;
      out.push({ icon: "trophy", title: `Top ${t.top_cut}${changes ? ": cambia el formato" : ""}`, text: `Los mejores ${t.top_cut} pasan a eliminación directa, ${bestOfText(t.top_best_of)}.` });
    }
  }
  const third = thirdPlaceRule(t);
  if (third) out.push(third);
  const policy = effectiveDeckPolicy(t);
  out.push({ icon: "card", title: policy === "fijo" ? "Mazo fijo" : policy === "por_ronda" ? "Mazo por ronda" : "Mazo libre", text: deckRuleText(policy, declaresByPick(t.restrictions), reportOnly(t.restrictions)) });
  const list = allowedArchetypes(t.restrictions);
  if (list.length) out.push({ icon: "filter", title: `Solo ${list.length} mazos permitidos`, text: list.join(" · ") });
  const other = describeRestrictions(t.restrictions).filter((r) => !r.startsWith(ARCH_RULE));
  if (other.length) out.push({ icon: "ban", title: "Restricciones de mazo", text: other.join(". ") + "." });
  if (t.pace.kind === "ventana") {
    const hh = t.starts_at ? fmtTime(t.starts_at) : null;
    if (t.pace.fixed) {
      out.push({ icon: "cal", title: "Una ronda al día a hora fija", text: `Cada ronda sale ${hh ? `a las ${hh}` : "a la hora de inicio"} y cierra a esa hora del día siguiente. Si terminas antes, tu siguiente mesa sale a esa hora.` });
    } else {
      out.push({ icon: "cal", title: "Cada ronda tiene plazo", text: `${t.pace.windowHours ?? 24} horas para acordar y jugar cada encuentro.` });
    }
    out.push({ icon: "judge", title: "Si tu mesa queda sin resultado", text: "Al cierre, si solo uno estuvo activo gana ese; si ninguno, pierden los dos. Si los dos estuvieron activos, tienen 1 h para decir qué pasó; si nadie responde es empate (en el top cut pasa el mejor sembrado)." });
  } else {
    const mins = (bo: number) => t.round_minutes ?? (bo === 3 ? TIMING.round.bo3 : TIMING.round.bo1);
    out.push({ icon: "clock", title: "Tiempo por ronda", text: `${mins(t.swiss_best_of)} minutos${t.top_cut >= 2 && t.top_best_of !== t.swiss_best_of ? ` (${mins(t.top_best_of)} en el top)` : ""}.` });
    out.push({ icon: "user", title: "Llega a tu mesa", text: t.noshow_minutes
      ? `Entra y toca "Estoy en la mesa". A los ${t.noshow_minutes} minutos sin llegar, tu rival puede quedarse con la victoria y sales del torneo.`
      : `Entra y toca "Estoy en la mesa". Si tu rival no llega, llama al juez.` });
    if (t.auto_advance !== false) out.push({ icon: "zap", title: "Rondas seguidas", text: t.pace.kind === "jornadas"
      ? "Dentro de cada jornada, la siguiente ronda sale sola un minuto después de que terminan todas las mesas. Después de la final, el torneo se cierra solo. Te avisamos."
      : "La siguiente ronda sale sola un minuto después de que terminan todas las mesas. Después de la final, el torneo se cierra solo. Te avisamos." });
  }
  return out;
}

/**
 * 3.er lugar: no se juega partido. Entre quienes pierden en semifinales queda arriba quien terminó mejor
 * en la fase previa (tabla del suizo o tabla general de grupos); en eliminación directa, por sorteo del torneo.
 */
export function thirdPlaceRule(t: Pick<T, "format" | "top_cut" | "group_count" | "group_advance">): RuleItem | null {
  const title = "3.er lugar sin partido";
  if (t.format === "swiss_topcut" && t.top_cut >= 4) {
    return { icon: "star", title, text: "No se juega partido por el 3.er lugar. De los dos que pierden en semifinales, queda 3.º quien terminó más arriba en la tabla del suizo; el otro queda 4.º." };
  }
  if (t.format === "groups" && (t.group_count ?? 4) * (t.group_advance ?? 2) >= 4) {
    return { icon: "star", title, text: "No se juega partido por el 3.er lugar. De los dos que pierden en semifinales, queda 3.º quien sumó más en la fase de grupos (puntos y desempates de la tabla general); el otro queda 4.º." };
  }
  if (t.format === "single_elim") {
    return { icon: "star", title, text: "No se juega partido por el 3.er lugar. De los dos que pierden en semifinales, el 3.º se decide por el sorteo del torneo, hecho antes de empezar." };
  }
  return null;
}
