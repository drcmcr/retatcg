// Modelo del formulario de torneo: valores por defecto y conversión desde un torneo guardado
// (editar o copiar uno anterior). Sin "use client": lo usan las páginas del servidor.
import type { Prize } from "@/lib/game";
import type { Restrictions } from "@/lib/restrictions";
import type { T } from "@/lib/tournament";
import type { MedalConfig } from "@reta/torneo";

export type Session = { startsAt: string; rounds: string };
export type FormValue = {
  name: string; club: string; category: string; format: string; swiss_rounds: number; top_cut: number; swiss_best_of: number; top_best_of: number;
  pace: string; windowHours: number; /** Ventana: ronda diaria a hora fija. */ fixedTime: boolean; /** Ventana: hora base de cada mesa ("" = cada mesa acuerda). */ playAt: string; sessions: Session[]; starts_at: string; checkin_minutes: number; capacity: number; deck_policy: string;
  restrictions: Restrictions; min_rank: number; prizes: string; notes: string; round_minutes: string; expected: number; invite_only: boolean; priority_hours: number; prize_list: Prize[]; /** Torneo especial: nombre y subtítulo de su medalla. */ event_badge: { name: string; subtitle: string; design?: string } | null;
  /** Medalla: null = el sistema elige una válida. */ medal: MedalConfig | null; req_medals: number; req_medals_category: string;
  prize_hours: number; auto_advance: boolean; auto_rounds: boolean; noshow_minutes: number | null; confirm_minutes: string;
  group_count: number; group_advance: number;
};

export const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function defaultStart(): Date {
  const d = new Date(Date.now() + 2 * 86400000);
  d.setHours(18, 0, 0, 0);
  return d;
}

export function defaultForm(): FormValue {
  const d = defaultStart();
  return {
    name: "", club: "", category: "comunitario", format: "swiss_topcut", swiss_rounds: 5, top_cut: 4, swiss_best_of: 1, top_best_of: 3,
    pace: "en_vivo", windowHours: 24, fixedTime: true, playAt: "20:00", sessions: [{ startsAt: toLocal(d), rounds: "1,2,3" }], starts_at: toLocal(d), checkin_minutes: 30, capacity: 32,
    deck_policy: "por_ronda", restrictions: {}, min_rank: 0, prizes: "", notes: "", round_minutes: "", expected: 24, invite_only: false, priority_hours: 0, prize_list: [], event_badge: null, medal: null, req_medals: 0, req_medals_category: "comunitario",
    prize_hours: 48, auto_advance: true, auto_rounds: true, noshow_minutes: 10, confirm_minutes: "", group_count: 4, group_advance: 2,
  };
}

/** Valores del formulario a partir de un torneo guardado. `copy` deja fechas nuevas para usarlo como plantilla. */
export function formFromTournament(t: T, copy = false): FormValue {
  const local = (iso: string) => toLocal(new Date(iso));
  const fresh = toLocal(defaultStart());
  return {
    name: t.name, club: t.club ?? "", category: t.category, format: t.format, swiss_rounds: t.swiss_rounds, top_cut: t.top_cut || 4,
    swiss_best_of: t.swiss_best_of, top_best_of: t.top_best_of, pace: t.pace.kind, windowHours: t.pace.windowHours ?? 24, fixedTime: !!t.pace.fixed, playAt: t.pace.playAt ?? "",
    sessions: copy ? [{ startsAt: fresh, rounds: (t.pace.sessions?.[0]?.rounds ?? [1, 2, 3]).join(",") }]
      : (t.pace.sessions ?? []).map((s) => ({ startsAt: local(s.startsAt), rounds: s.rounds.join(",") })),
    starts_at: copy ? fresh : local(t.starts_at), checkin_minutes: t.checkin_minutes, capacity: t.capacity, deck_policy: t.deck_policy,
    restrictions: (t.restrictions ?? {}) as Restrictions, min_rank: t.min_rank, prizes: t.prizes ?? "", prize_list: t.prize_list ?? [],
    prize_hours: t.prize_hours ?? 48, auto_advance: t.auto_advance ?? true, auto_rounds: !!t.auto_rounds, noshow_minutes: t.noshow_minutes ?? null,
    confirm_minutes: t.confirm_minutes ? String(t.confirm_minutes) : "", notes: t.notes ?? "",
    round_minutes: t.round_minutes ? String(t.round_minutes) : "", expected: t.capacity, invite_only: !!t.invite_only, priority_hours: t.priority_hours ?? 0,
    event_badge: !copy && t.event_badge ? { name: t.event_badge.name, subtitle: t.event_badge.subtitle ?? "", ...(t.event_badge.design ? { design: t.event_badge.design } : {}) } : null,
    // Una plantilla no copia la gema: cada torneo lleva la suya.
    medal: !copy && t.medal?.gradient ? (t.medal as MedalConfig) : null, req_medals: t.req_medals ?? 0, req_medals_category: t.req_medals_category ?? "comunitario",
    group_count: t.group_count ?? 4, group_advance: t.group_advance ?? 2,
  };
}
