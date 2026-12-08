// "Cómo funciona este torneo": todo el comportamiento del torneo en lenguaje simple, armado solo con su configuración.
// Lo usan la pestaña Info, la página de reglas (/torneo/[code]/reglas), la revisión al crear y la mesa.
import { eliminationRounds, TIMING, WINDOW } from "@reta/torneo";
import type { IconName } from "@/components/Icon";
import { fmtDateTime, fmtTime } from "@/lib/format";
import { CATEGORY, PRIZE_PLACE_LABEL, formatLabel, sortPrizes, type Prize } from "@/lib/game";
import { allowedArchetypes, declaresByPick } from "@/lib/restrictions";
import { bestOfText, deckRuleText, effectiveDeckPolicy, reportOnly, thirdPlaceRule } from "@/lib/rules";

export type GuideT = {
  format: string; swiss_rounds: number; top_cut: number; swiss_best_of: number; top_best_of: number;
  deck_policy: string; restrictions: Record<string, unknown> | null;
  pace: { kind: string; windowHours?: number; fixed?: boolean; sessions?: { startsAt: string; rounds: number[] }[] };
  starts_at: string | null; round_minutes: number | null; noshow_minutes?: number | null; confirm_minutes?: number | null;
  checkin_minutes?: number; auto_advance?: boolean; auto_rounds?: boolean; group_count?: number; group_advance?: number;
  category: string; capacity?: number; prize_list?: Prize[] | null; prize_hours?: number | null; prizes?: string | null;
  event_badge?: { name: string; premium_top?: number | null } | null; status?: string;
  min_rank?: number; req_medals?: number | null; req_medals_category?: string;
};
export type GuideRound = { number: number; stage: string; started_at: string | null; ends_at: string | null };
export type GuideItem = { title?: string; text: string };
export type GuideSection = { id: string; icon: IconName; title: string; items: GuideItem[] };
export type Guide = { essentials: { icon: IconName; text: string }[]; sections: GuideSection[] };

const HOUR = 3_600_000;
const banned = (t: GuideT) => ((t.restrictions ?? {}) as { bannedCards?: string[] }).bannedCards ?? [];

/** Nombre de cada ronda del top: final, semifinal, cuartos… */
function topName(i: number, total: number): string {
  const left = total - i + 1;
  return left === 1 ? "Final" : left === 2 ? "Semifinal" : left === 3 ? "Cuartos de final" : `Top, ronda ${i}`;
}

/** Calendario de rondas por ventana a hora fija: las que ya salieron con sus fechas reales y el resto proyectado. */
function fixedCalendar(t: GuideT, rounds: GuideRound[]): GuideItem[] {
  if (!t.starts_at) return [];
  const hours = t.pace.windowHours ?? WINDOW.defaultHours;
  const swiss = t.format === "single_elim" ? 0 : t.swiss_rounds;
  const top = t.format === "swiss_topcut" && t.top_cut >= 2 ? eliminationRounds(t.top_cut) : 0;
  const start = Date.parse(t.starts_at);
  const out: GuideItem[] = [];
  for (let n = 1; n <= swiss + top; n++) {
    const real = rounds.find((r) => r.number === n);
    const opens = real?.started_at ? Date.parse(real.started_at) : start + (n - 1) * hours * HOUR;
    const closes = real?.ends_at ? Date.parse(real.ends_at) : start + n * hours * HOUR;
    const title = n <= swiss ? `Ronda ${n}` : topName(n - swiss, top);
    out.push({ title, text: `Sale ${fmtDateTime(new Date(opens))} · cierra ${fmtDateTime(new Date(closes))}` });
  }
  return out;
}

function prizeLines(t: GuideT, short = false): string[] {
  const by = new Map<string, string[]>();
  // En "lo esencial" se quita el "a elección" repetido (se dice una vez al final).
  const clean = (d: string) => (short ? d.replace(/\s+a elecci[oó]n\s*$/i, "").replace(/^Carta\s+/i, "") : d);
  for (const p of sortPrizes(t.prize_list ?? [])) by.set(p.place, [...(by.get(p.place) ?? []), clean(p.detail)]);
  return [...by].map(([place, list]) => `${PRIZE_PLACE_LABEL[place] ?? place}: ${list.join(" + ")}`);
}

export function tournamentGuide(t: GuideT, rounds: GuideRound[] = []): Guide {
  const ventana = t.pace.kind === "ventana";
  const fixed = ventana && !!t.pace.fixed;
  const hours = t.pace.windowHours ?? WINDOW.defaultHours;
  const hh = t.starts_at ? fmtTime(t.starts_at) : "la hora de inicio";
  const bans = banned(t);
  const honor = reportOnly(t.restrictions);
  const policy = effectiveDeckPolicy(t);
  const prizes = prizeLines(t);
  const cat = CATEGORY[t.category];
  const top = t.format === "swiss_topcut" && t.top_cut >= 2;
  const confirmMin = t.confirm_minutes ?? (ventana ? WINDOW.autoConfirm : TIMING.autoConfirm);

  // ── Lo esencial (5 líneas) ──
  const essentials: Guide["essentials"] = [];
  if (t.starts_at) {
    essentials.push({ icon: "cal", text: `Empieza ${fmtDateTime(t.starts_at)}. ${fixed ? `Una ronda al día: sale a las ${hh} y cierra a las ${hh} del día siguiente.` : ventana ? `Cada ronda tiene ${hours} h para jugarse.` : t.pace.kind === "jornadas" ? "Se juega por jornadas." : `Check-in desde ${t.checkin_minutes ?? 30} min antes.`}` });
  }
  essentials.push({ icon: "list", text: `${formatLabel(t)}.${t.auto_rounds && t.format !== "groups" && t.format !== "single_elim" ? " Si llegan pocos, se ajustan las rondas." : ""}` });
  essentials.push({ icon: bans.length ? "ban" : "card", text: bans.length ? `Prohibida: ${bans.join(", ")}.${honor ? " Si tu rival la usa, repórtalo y queda expulsado." : ""}` : policy === "libre" ? "Mazo libre." : policy === "fijo" ? "Un solo mazo todo el torneo." : "Declaras tu mazo antes de cada ronda." });
  if (prizes.length) {
    const all = (t.prize_list ?? []).every((p) => p.choice === "libre" || p.choice === "lista");
    essentials.push({ icon: "gift", text: `Premios${all ? " (cartas a elección)" : ""}: ${prizeLines(t, true).join(" · ")}.` });
  }
  essentials.push({ icon: "judge", text: "¿Algo falla en tu mesa? Toca Llamar juez." });

  const sections: GuideSection[] = [];

  // ── Calendario ──
  const cal: GuideItem[] = [];
  if (fixed) {
    cal.push({ text: `Cada ronda sale a las ${hh} y cierra a las ${hh} del día siguiente. Aunque todos terminen antes, la siguiente sale a esa hora.` });
    cal.push(...fixedCalendar(t, rounds));
    if (t.auto_rounds && t.status !== "running" && t.status !== "finished") cal.push({ text: "Si al empezar hay pocos inscritos (8 o menos), se juega a menos rondas y el calendario se acorta. Te avisamos con notificación y correo." });
  } else if (ventana) {
    cal.push({ text: `Cada ronda dura ${hours} h desde que sale. Si todas las mesas terminan antes, la siguiente sale en ese momento.` });
  } else if (t.pace.kind === "jornadas") {
    for (const [i, s] of (t.pace.sessions ?? []).entries()) cal.push({ title: `Jornada ${i + 1}`, text: `${fmtDateTime(s.startsAt)} · rondas ${s.rounds.join(", ")}` });
  } else if (t.starts_at) {
    const mins = (bo: number) => t.round_minutes ?? (bo === 3 ? TIMING.round.bo3 : TIMING.round.bo1);
    cal.push({ text: `Empieza ${fmtDateTime(t.starts_at)}. Check-in desde ${t.checkin_minutes ?? 30} min antes; si no lo haces, pierdes tu lugar.` });
    cal.push({ text: `Cada ronda dura ${mins(t.swiss_best_of)} min${top && t.top_best_of !== t.swiss_best_of ? ` (${mins(t.top_best_of)} en el top)` : ""}. ${t.auto_advance !== false ? "La siguiente sale sola un minuto después de que terminan todas las mesas." : "El organizador saca la siguiente."}` });
  }
  if (cal.length) sections.push({ id: "calendario", icon: "cal", title: "Calendario", items: cal });

  // ── Formato ──
  const fmt: GuideItem[] = [];
  if (t.format === "single_elim") fmt.push({ text: `Eliminación directa, ${bestOfText(t.top_best_of)}. Quien pierde, sale.` });
  else if (t.format === "groups") {
    fmt.push({ text: `${t.group_count ?? 4} grupos: juegas contra todos los de tu grupo, ${bestOfText(t.swiss_best_of)}.` });
    fmt.push({ text: `Pasan ${t.group_advance ?? 2} por grupo a play offs, ${bestOfText(t.top_best_of)}.` });
  } else {
    fmt.push({ title: `Suizo, ${t.swiss_rounds} rondas`, text: `Juegas todas las rondas aunque pierdas. Te emparejan con alguien de tu mismo récord y no repites rival. Cada encuentro es ${bestOfText(t.swiss_best_of)}.` });
    if (top) fmt.push({ title: `Top ${t.top_cut}`, text: `Los ${t.top_cut} mejores pasan a eliminación directa, ${bestOfText(t.top_best_of)}. En el top no hay empates.` });
    fmt.push({ title: "Desempates", text: "Primero los puntos (victoria 3, empate 1). Si hay empate: el porcentaje de victorias de tus rivales, luego el de los rivales de tus rivales y luego tu porcentaje de partidas ganadas." });
  }
  const third = thirdPlaceRule(t);
  if (third) fmt.push({ title: third.title, text: third.text });
  sections.push({ id: "formato", icon: "list", title: "Formato", items: fmt });

  // ── Cómo jugar tu mesa ──
  const play: GuideItem[] = ventana ? [
    { title: "1. Acuerda la hora", text: "Al salir la ronda te avisamos con tu rival. En la mesa propón una hora o marca tus horarios libres; si coinciden, te avisamos." },
    { title: "2. A la hora, entra a la mesa", text: "Toca \"Estoy en la mesa\" y busca a tu rival en Pocket con la contraseña de la partida." },
    { title: "3. Reporta", text: `Quien gane o pierda reporta el marcador y el otro confirma. Si tu rival no confirma, se confirma solo a los ${confirmMin} minutos.` },
  ] : [
    { title: "1. Entra a tu mesa", text: "Cuando sale la ronda te avisamos. Entra y toca \"Estoy en la mesa\"." },
    { title: "2. Juega", text: "Busca a tu rival en Pocket con la contraseña de la partida." },
    { title: "3. Reporta", text: `Uno reporta el marcador y el otro confirma. Si tu rival no confirma, se confirma solo a los ${confirmMin} minutos.` },
  ];
  play.push({ title: "Mensajes", text: "No hay chat libre: en la mesa hay mensajes rápidos (\"ya estoy buscando\", \"dame 2 minutos\"…) y el botón Llamar juez." });
  sections.push({ id: "mesa", icon: "play", title: "Cómo jugar tu mesa", items: play });

  // ── Si algo sale mal ──
  const bad: GuideItem[] = [];
  if (ventana) {
    bad.push({ title: "Tu rival no aparece", text: "Al cierre, si solo uno de los dos estuvo activo (marcó horarios, propuso o aceptó una hora, o llegó a la mesa), gana ese y el otro sale del torneo." });
    bad.push({ title: "Nadie se presentó", text: "Pierden los dos y salen del torneo." });
    bad.push({ title: "Los dos estuvieron activos pero no hay resultado", text: `Tienen ${WINDOW.answerMinutes / 60} h para responder Gané, Perdí o No jugamos (te llega aviso y correo). Si coinciden o responde uno, eso cuenta; si nadie responde es empate${top ? " (en el top pasa el mejor sembrado)" : ""}; si se contradicen, queda provisional y el juez lo revisa.` });
    bad.push({ title: "Reportaste y tu rival no confirmó", text: "Al cierre vale tu reporte." });
  } else {
    bad.push({ title: "Tu rival no llega", text: t.noshow_minutes ? `A los ${t.noshow_minutes} minutos de empezar la ronda puedes reclamar la victoria por ausencia; tu rival sale del torneo.` : "Llama al juez desde la mesa." });
  }
  bad.push({ title: "Desconexión", text: "La primera vez se repite la partida con contraseña nueva. Si vuelve a pasar, la partida es para quien se quedó." });
  bad.push({ title: "No están de acuerdo con el marcador", text: "Toca Disputar y el juez decide con el registro de la mesa y las capturas." });
  if (bans.length) bad.push({ title: "Tu rival usó una carta prohibida", text: "Toca Llamar juez → \"Mi rival usó una carta prohibida\" y manda captura. Si se confirma, la mesa es tuya y tu rival queda expulsado sin PR ni medalla." });
  bad.push({ title: "Ya no puedes seguir", text: "Toca \"Ya no puedo ir\" o retírate desde el torneo. Las rondas suizas que no juegues cuentan como derrota." });
  sections.push({ id: "problemas", icon: "judge", title: "Si algo sale mal", items: bad });

  // ── Mazo ──
  const deck: GuideItem[] = [{ text: deckRuleText(policy, declaresByPick(t.restrictions), honor) }];
  if (bans.length) deck.push({ title: "Cartas prohibidas", text: bans.join(", ") });
  const list = allowedArchetypes(t.restrictions);
  if (list.length) deck.push({ title: `Solo ${list.length} mazos permitidos`, text: list.join(" · ") });
  sections.push({ id: "mazo", icon: "card", title: "Mazo", items: deck });

  // ── Premios ──
  if (prizes.length || t.prizes) {
    const pr: GuideItem[] = prizes.map((x) => ({ text: x }));
    const choose = (t.prize_list ?? []).some((p) => p.choice === "libre" || p.choice === "lista");
    if (choose) pr.push({ title: "Tú eliges", text: "Al terminar, en Premios eliges cuál quieres (de la lista o la que tú digas)." });
    pr.push({ title: "Entrega", text: `El organizador te lo entrega en las ${t.prize_hours ?? 48} h siguientes${t.prizes ? ` (${t.prizes.replace(/\.$/, "")})` : ""}. Cuando lo recibas, confírmalo; si no llega a tiempo, toca "No me llegó" y se abre un caso.` });
    sections.push({ id: "premios", icon: "gift", title: "Premios", items: pr });
  }

  // ── Medalla, PR y rango ──
  const rew: GuideItem[] = [];
  const special = !!t.event_badge;
  const topText = special ? `top ${t.event_badge!.premium_top ?? 4}` : "top 2 si terminan menos de 8, top 4 desde 8 y top 8 desde 16";
  rew.push({
    title: special ? `Medalla especial: ${t.event_badge!.name}` : "Medalla del torneo",
    text: t.category === "casual" && !special
      ? "Todos los que terminan reciben la medalla de participante, numerada por su lugar final."
      : `Todos los que terminan reciben la medalla de este torneo, numerada por su lugar final: campeón, ${topText} y participante. Quien se retira o es expulsado no la recibe.`,
  });
  if ((t.min_rank ?? 0) > 0 || (t.req_medals ?? 0) > 0) {
    const req = [
      (t.min_rank ?? 0) > 0 ? `rango ${["Explorador", "Rastreador", "Trampero", "Cazador", "Cazador Experto", "Maestro Cazador"][t.min_rank!]} o superior` : null,
      (t.req_medals ?? 0) > 0 ? `${t.req_medals} ${t.req_medals === 1 ? "medalla Top" : "medallas Top"} de ${t.req_medals_category === "mayor" ? "torneos mayores" : t.req_medals_category === "clasificatorio" ? "clasificatorios o mayores" : "comunitarios o superiores"} en la temporada` : null,
    ].filter(Boolean);
    rew.push({ title: "Para entrar", text: `Pide ${req.join(" o ")}.${req.length > 1 ? " Basta con cumplir uno." : ""}` });
  }
  rew.push({ title: "PR y rango", text: cat?.pr === "Sin PR" ? "Este torneo es casual: no da PR." : `Da PR (${cat?.pr ?? "PR"}) si juegan 8 o más jugadores con cuenta. Ganar suma, perder resta un poco y el lugar final da bono.` });
  sections.push({ id: "recompensas", icon: "star", title: "Medalla, PR y rango", items: rew });

  // ── Avisos ──
  const notes: GuideItem[] = ventana ? [
    { title: "El día anterior", text: "Recordatorio de que empieza y cómo funciona." },
    { title: "Al salir cada ronda", text: "Tu mesa, tu rival y hasta cuándo tienes para jugar." },
    { title: "Al acordar horario", text: "Cuando tu rival propone o acepta una hora, y 15 minutos antes de la hora acordada." },
    { title: `Faltando ${WINDOW.deadlineReminderHours} h`, text: "Si tu mesa sigue sin jugarse." },
    { title: "Si tu mesa queda sin resultado", text: "Aviso y correo para responder en 1 h." },
    { title: "Al terminar", text: "Tu lugar, PR, tu medalla y premios." },
  ] : [
    { title: "El día anterior", text: "Recordatorio para confirmar que vas." },
    { title: "Al abrir el check-in", text: "Aviso y correo para hacer check-in a tiempo." },
    { title: "Al salir cada ronda", text: "Tu mesa y tu rival. Si no llegas, te avisamos a los 3 y 7 minutos." },
    { title: "Al terminar", text: "Tu lugar, PR, tu medalla y premios." },
  ];
  notes.push({ text: "Activa los avisos en Perfil → Ajustes para que te lleguen aunque no tengas la app abierta." });
  sections.push({ id: "avisos", icon: "bell", title: "Avisos que te van a llegar", items: notes });

  return { essentials, sections };
}
