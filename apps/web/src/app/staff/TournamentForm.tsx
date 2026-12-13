"use client";
// Crear torneo por pasos (6) y editar en una sola página con secciones plegables.
// Mismos datos y mismas reglas que antes: solo cambia cómo se piden.
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import {
  PR_RULES, completeSessions, eliminationRounds, estimateTournamentMinutes, estimateWindowDays, groupStageRounds, groupsPlannedRounds,
  recommendedSwissRounds, recommendedTopCut, validateSessions,
} from "@reta/torneo";
import { createTournament, updateTournament } from "@/actions/staff";
import { useToast } from "@/components/client";
import { Icon } from "@/components/Icon";
import { effectiveMedal, medalErrors, MedalPicker, type UsedGem } from "./MedalPicker";
import { PrizePhotos } from "@/components/Prizes";
import { ImageUpload } from "@/components/Upload";
import { NumInput } from "@/components/NumInput";
import { TournamentGuide } from "@/components/TournamentGuide";
import { tournamentGuide } from "@/lib/guide";
import { CATEGORY, PRIZE_CHOICES, PRIZE_KIND, PRIZE_KINDS, PRIZE_PLACES, lockedOnPublish, type Prize } from "@/lib/game";
import { RANK_NAMES } from "@/lib/ranks";
import { type Restrictions } from "@/lib/restrictions";
import { defaultForm, type FormValue } from "@/lib/tournament-form";

export { defaultForm, type FormValue };

const m = PR_RULES.multiplier;
const STEPS = ["Lo básico", "Formato", "Mazos", "Mesa y tiempos", "Inscripción y premios", "Revisa y publica"] as const;
const DRAFT = "reta:crear:v1";

const CATEGORY_TEXT: Record<string, string> = {
  casual: "Para jugar por diversión. No da PR ni medallas.",
  comunitario: `La liga de tu comunidad. PR ×${m.comunitario} y medallas si juegan al menos ${PR_RULES.minAccountPlayers} jugadores con cuenta.`,
  clasificatorio: `Más competitivo. PR ×${m.clasificatorio}. Lo aprueba el superadmin antes de abrir inscripción.`,
  mayor: `Los eventos grandes de la temporada. PR ×${m.mayor}. Lo aprueba el superadmin.`,
};
const FORMAT_TEXT: Record<string, string> = {
  swiss_topcut: "Todos juegan las rondas suizas contra rivales con puntos parecidos; los mejores pasan a eliminación directa.",
  swiss: "Todos juegan todas las rondas. Gana quien sume más puntos; los empates se rompen por la fuerza de los rivales.",
  single_elim: "Quien pierde, sale. Rápido, pero la mitad se va en la primera ronda.",
  groups: "Los jugadores se reparten en grupos y juegan contra todos los de su grupo; los mejores de cada grupo pasan a play offs (eliminación directa).",
};

/** Rondas que tendrá el torneo según el formulario (eliminación y grupos se estiman con el cupo; al empezar se ajustan). */
function plannedRounds(f: FormValue): number {
  if (f.format === "swiss") return f.swiss_rounds;
  if (f.format === "swiss_topcut") return f.swiss_rounds + eliminationRounds(f.top_cut);
  if (f.format === "single_elim") return eliminationRounds(f.capacity);
  return groupsPlannedRounds(f.capacity, f.group_count, f.group_advance);
}

/** Jornadas del formulario como las guarda el servidor, con las rondas finales completadas en la última jornada. */
function sessionsOf(f: FormValue) {
  const raw = f.sessions.map((s) => ({ startsAt: Date.parse(s.startsAt), rounds: s.rounds.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0) }));
  return completeSessions(raw, plannedRounds(f));
}
const PACE_TEXT: Record<string, string> = {
  en_vivo: "Todo el torneo en una sola sesión, con reloj por ronda.",
  jornadas: "Repartido en varios días: cada jornada se juega en vivo y abre su check-in 30 minutos antes.",
  ventana: "Sin hora fija: cada ronda dura 24 o 48 horas y cada pareja acuerda cuándo jugar.",
};
const DECK_TEXT: Record<string, string> = {
  libre: "Nadie declara mazo. Cada quien juega lo que quiera.",
  por_ronda: "Antes de cada ronda, cada jugador sube la captura del mazo que va a usar. Pueden cambiarlo entre rondas.",
  fijo: "Un solo mazo para todo el torneo: lo declaran al inscribirse con captura y no se cambia.",
};

type Opt<V> = { v: V; l: string };

/** Opciones a la vista (2 a 4): la elegida va en lima con palomita, no solo por color. */
function Choice<V extends string | number>({ label, value, options, onChange, disabled, cols }: {
  label: string; value: V; options: Opt<V>[]; onChange: (v: V) => void; disabled?: boolean; cols?: number;
}) {
  return (
    <div className="opts n4" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button key={String(o.v)} type="button" role="radio" aria-checked={on} disabled={disabled && !on} onClick={() => !disabled && onChange(o.v)}>
            {on && <Icon name="check" size={16} weight={3} />}{o.l}
          </button>
        );
      })}
    </div>
  );
}

/** Número con − y + (y el campo editable en medio). */
function Count({ id, label, value, min, max, onValue, unit, hint, disabled }: {
  id: string; label: string; value: number; min: number; max: number; onValue: (n: number) => void; unit?: string; hint?: string; disabled?: boolean;
}) {
  return (
    <div className="row wrap" style={{ gap: 10 }}>
      <button type="button" className="btn g n4 cnt" aria-label={`${label}: menos`} disabled={disabled || value <= min} onClick={() => onValue(Math.max(min, value - 1))}><Icon name="minus" size={18} /></button>
      <NumInput id={id} aria-label={label} className="inp mono cnt-v" min={min} max={max} value={value} onValue={onValue} disabled={disabled} />
      <button type="button" className="btn g n4 cnt" aria-label={`${label}: más`} disabled={disabled || value >= max} onClick={() => onValue(Math.min(max, value + 1))}><Icon name="plus" size={18} /></button>
      {unit && <span className="sm">{unit}</span>}
      {hint && <span className="pill c">{hint}</span>}
    </div>
  );
}

function Toggle({ checked, onChange, label, desc, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="tog" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="grow col" style={{ gap: 2, textAlign: "left" }}><b>{label}</b><span className="sm">{desc}</span></span>
      <span className="tog-k" aria-hidden="true"><span>{checked && <Icon name="check" size={14} weight={3} />}</span></span>
    </button>
  );
}

function Card({ title, desc, children, locked }: { title: string; desc?: string; children: ReactNode; locked?: boolean }) {
  return (
    <section className="box n4 fcard">
      <div className="row" style={{ gap: 8 }}>
        <h3 className="grow">{title}</h3>
        {locked && <span className="pill o"><Icon name="lock" size={14} />Bloqueado</span>}
      </div>
      {desc && <p className="sm" style={{ margin: 0 }}>{desc}</p>}
      {children}
    </section>
  );
}

const withValue = <V extends string | number>(opts: Opt<V>[], v: V, l: (v: V) => string): Opt<V>[] => (opts.some((o) => o.v === v) ? opts : [...opts, { v, l: l(v) }]);

export function TournamentForm({ initial, id, locked, decksLocked = locked, superadmin, templates = [], userId, imageUrls = {}, usedGems = [] }: {
  initial?: FormValue; id?: string; locked?: boolean; /** Reglas de mazo: editables con la inscripción abierta hasta que alguien registra mazo. */ decksLocked?: boolean; superadmin?: boolean; templates?: { id: string; label: string; value: FormValue }[];
  userId: string; imageUrls?: Record<string, string>; usedGems?: UsedGem[];
}) {
  const creating = !id;
  const [f, setF] = useState<FormValue>(initial ?? defaultForm());
  const [step, setStep] = useState(0);
  // Vistas previas de fotos de premios: las ya guardadas (enlace firmado) y las recién subidas (blob local).
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>(imageUrls);
  const [archText, setArchText] = useState((f.restrictions.allowedArchetypes ?? []).join("\n"));
  // Texto tal cual se escribe (con espacios), para no recortarlo mientras se teclea; la lista se saca de aquí.
  const [banText, setBanText] = useState((f.restrictions.bannedCards ?? []).join(", "));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const set = <K extends keyof FormValue>(k: K, v: FormValue[K]) => setF((x) => ({ ...x, [k]: v }));
  const setR = (patch: Partial<Restrictions>) => setF((x) => ({ ...x, restrictions: { ...x.restrictions, ...patch } }));

  // Si Android recarga la página a media creación, se recupera lo escrito.
  useEffect(() => {
    if (!creating) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null") as { f: FormValue; step: number } | null;
      if (saved?.f) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restaurar borrador al montar
        setF({ ...defaultForm(), ...saved.f });
        setStep(Math.min(Math.max(0, saved.step ?? 0), STEPS.length - 1));
        setArchText((saved.f.restrictions?.allowedArchetypes ?? []).join("\n"));
        setBanText((saved.f.restrictions?.bannedCards ?? []).join(", "));
      }
    } catch { /* nada */ }
  }, [creating]);
  useEffect(() => {
    if (!creating) return;
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ f, step })); } catch { /* nada */ }
  }, [creating, f, step]);

  const estimate = useMemo(() => {
    const top = f.format === "swiss_topcut" ? f.top_cut : f.format === "single_elim" ? f.expected : f.format === "groups" ? Math.min(f.expected, f.group_count * f.group_advance) : 0;
    const swiss = f.format === "single_elim" ? 0 : f.format === "groups" ? groupStageRounds(f.expected, f.group_count) : f.swiss_rounds;
    if (f.pace === "ventana") return `${estimateWindowDays({ swissRounds: swiss, topCut: top, windowHours: f.windowHours })} días`;
    const mins = estimateTournamentMinutes({ players: Math.max(2, f.expected), swissBestOf: f.swiss_best_of as 1 | 3, topCut: top, topCutBestOf: f.top_best_of as 1 | 3 });
    return `≈ ${(mins / 60).toFixed(1)} h`;
  }, [f]);
  const recRounds = recommendedSwissRounds(f.expected);

  const planned = plannedRounds(f);
  const completed = f.pace === "jornadas" ? sessionsOf(f) : [];
  const typed = Math.max(0, ...f.sessions.flatMap((s) => s.rounds.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0)));

  function payload(): Record<string, unknown> {
    const pace = f.pace === "ventana" ? { kind: "ventana", windowHours: f.windowHours, ...(f.fixedTime ? { fixed: true } : {}), ...(f.playAt ? { playAt: f.playAt } : {}) }
      : f.pace === "jornadas" ? { kind: "jornadas", sessions: sessionsOf(f).map((s) => ({ startsAt: new Date(s.startsAt).toISOString(), rounds: s.rounds })) }
      : { kind: "en_vivo" };
    const startsAt = f.pace === "jornadas" && f.sessions[0] ? new Date(f.sessions[0].startsAt) : new Date(f.starts_at);
    const base: Record<string, unknown> = {
      name: f.name, club: f.club, swiss_rounds: f.swiss_rounds, top_cut: f.top_cut,
      pace, starts_at: startsAt.toISOString(), checkin_minutes: f.checkin_minutes, capacity: f.capacity, min_rank: f.min_rank,
      prizes: f.prizes, notes: f.notes, round_minutes: f.round_minutes, confirm_minutes: f.confirm_minutes, invite_only: f.invite_only, priority_hours: f.invite_only ? 0 : f.priority_hours ?? 0,
      event_badge: f.event_badge?.name.trim() ? { name: f.event_badge.name.trim(), subtitle: f.event_badge.subtitle.trim(), ...(f.event_badge.design ? { design: f.event_badge.design } : {}) } : null,
      medal: effectiveMedal(f.category, !!f.event_badge, f.medal, usedGems),
      req_medals: f.req_medals || null, req_medals_category: f.req_medals_category,
      prize_hours: f.prize_hours, auto_advance: f.auto_advance, auto_rounds: f.auto_rounds ?? false, noshow_minutes: f.noshow_minutes,
      ...(f.format === "groups" ? { group_count: f.group_count, group_advance: f.group_advance } : {}),
      prize_list: f.prize_list.filter((x) => x.detail.trim()).map(({ optionsText, ...x }) => {
        const choice = x.choice ?? "none";
        const options = choice === "lista" ? (optionsText ?? (x.options ?? []).join("\n")).split("\n").map((o) => o.trim()).filter(Boolean) : undefined;
        return { place: x.place, kind: x.kind, detail: x.detail.trim(), ...(choice !== "none" ? { choice } : {}), ...(options ? { options } : {}), ...(x.images?.length ? { images: x.images } : {}) };
      }),
    };
    if (!locked) Object.assign(base, { category: f.category, format: f.format, swiss_best_of: f.swiss_best_of, top_best_of: f.top_best_of });
    if (!decksLocked) Object.assign(base, { deck_policy: f.deck_policy, restrictions: f.restrictions });
    return base;
  }

  /** Lo que falta en un paso; null si está completo. */
  function problem(i: number): string | null {
    if (i === 0 && f.name.trim().length < 3) return "Ponle nombre al torneo (3 letras o más).";
    if (i === 1 && f.pace === "jornadas") {
      if (!f.sessions.some((s) => s.rounds.trim())) return "Indica qué rondas van en cada jornada.";
      if (f.sessions.some((s) => !s.startsAt)) return "Pon fecha y hora a cada jornada.";
      const errs = validateSessions(sessionsOf(f), plannedRounds(f));
      if (errs.length) return errs[0]!;
    }
    if (i === 1 && f.format === "groups" && f.capacity < f.group_count * 3) return `Con ${f.group_count} grupos el cupo debe ser de al menos ${f.group_count * 3} jugadores.`;
    if (i === 4) {
      if (f.prize_list.some((x) => !x.detail.trim())) return "Describe cada premio o quita los que estén vacíos.";
      if (f.event_badge && f.event_badge.name.trim().length < 3) return "Ponle nombre a la medalla especial (3 letras o más) o apaga \"Torneo especial\".";
      const me = medalErrors(f.category, !!f.event_badge, effectiveMedal(f.category, !!f.event_badge, f.medal, usedGems), usedGems);
      if (me.length) return `Medalla: ${me[0]}`;
      const bad = f.prize_list.find((x) => x.choice === "lista" && (x.optionsText ?? (x.options ?? []).join("\n")).split("\n").filter((o) => o.trim()).length < 2);
      if (bad) return `“${bad.detail || "Un premio"}”: pon al menos 2 opciones, una por línea.`;
    }
    return null;
  }

  function go(target: number) {
    setError(null);
    for (let i = 0; i < target; i++) {
      const p = problem(i);
      if (p) { setStep(i); setError(p); return; }
    }
    setStep(target);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function submit(publish: boolean) {
    setError(null);
    for (let i = 0; i < 5; i++) {
      const p = problem(i);
      if (p) { if (creating) setStep(i); return setError(p); }
    }
    start(async () => {
      if (creating) { try { sessionStorage.removeItem(DRAFT); } catch { /* nada */ } }
      const r = id ? await updateTournament(id, payload()) : await createTournament(payload(), publish);
      if (r && !r.ok) {
        if (creating) { try { sessionStorage.setItem(DRAFT, JSON.stringify({ f, step })); } catch { /* nada */ } }
        return setError(r.error);
      }
      if (id) toast({ tone: "ok", text: "Cambios guardados." });
    });
  }

  function applyTemplate(tid: string) {
    const t = templates.find((x) => x.id === tid);
    if (!t) return;
    setF(t.value);
    setArchText((t.value.restrictions.allowedArchetypes ?? []).join("\n"));
    setBanText((t.value.restrictions.bannedCards ?? []).join(", "));
    toast({ tone: "ok", text: "Copiamos la configuración. Revisa el nombre y la fecha." });
  }

  // ───────── Secciones ─────────

  const basics = (
    <>
      {creating && templates.length > 0 && step === 0 && (
        <Card title="Copiar de un torneo anterior" desc="Trae formato, mazos, tiempos y premios. Después cambias nombre y fecha.">
          <select className="inp" aria-label="Torneo a copiar" defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
            <option value="" disabled>Elige un torneo</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Card>
      )}
      <Card title="Nombre del torneo" desc="Sin marcas como Pokémon, Nintendo o PTCG, ni palabras como oficial, regional o mundial.">
        <input id="n" className="inp" aria-label="Nombre del torneo" value={f.name} maxLength={60} onChange={(e) => set("name", e.target.value)} placeholder="Copa Nocturna #13" />
      </Card>
      <Card title="Club u organización" desc="Opcional. Puede llevar Pokémon (Pokémon León), no Nintendo ni The Pokémon Company.">
        <input className="inp" aria-label="Club u organización" value={f.club} maxLength={40} onChange={(e) => set("club", e.target.value)} />
      </Card>
      <Card title="Categoría" desc="Define cuántos PR da y si necesita aprobación." locked={locked}>
        <Choice label="Categoría" value={f.category} onChange={(v) => set("category", v)} disabled={locked} cols={2}
          options={Object.entries(CATEGORY).map(([k, v]) => ({ v: k, l: v.label }))} />
        <span className="hint"><Icon name="info" size={15} /><span><b style={{ color: "var(--lime)" }}>{CATEGORY[f.category]?.label}:</b> {CATEGORY_TEXT[f.category]}</span></span>
        {["clasificatorio", "mayor"].includes(f.category) && !superadmin && <span className="hint warn"><Icon name="warn" size={15} />Espera la aprobación del superadmin antes de abrir inscripción.</span>}
      </Card>
      {f.pace !== "jornadas" ? (
        <Card title="Fecha y hora" desc={f.pace === "ventana" ? "Cuándo empieza la primera ronda." : "Hora de México. El check-in abre antes."}>
          <input id="st" className="inp" type="datetime-local" aria-label="Fecha y hora de inicio" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} />
        </Card>
      ) : (
        <Card title="Fecha y hora" desc="Por jornadas: la fecha de cada jornada se pone en Formato." ><span className="sm">{f.sessions.length} jornadas configuradas.</span></Card>
      )}
      <Card title="¿Cuántos jugadores esperas?" desc="Solo sirve para recomendar rondas, top cut y la duración. No limita nada.">
        <Count id="exp" label="Jugadores esperados" min={2} max={256} value={f.expected} unit="jugadores"
          onValue={(n) => setF((x) => ({ ...x, expected: n, swiss_rounds: recommendedSwissRounds(n) || x.swiss_rounds, top_cut: x.format === "swiss_topcut" ? (recommendedTopCut(n) || 4) : x.top_cut }))} />
      </Card>
    </>
  );

  const format = (
    <>
      <Card title="Tipo de torneo" locked={locked}>
        <Choice label="Tipo de torneo" value={f.format} onChange={(v) => set("format", v)} disabled={locked} cols={2}
          options={[{ v: "swiss_topcut", l: "Suizo + top" }, { v: "swiss", l: "Solo suizo" }, { v: "single_elim", l: "Eliminación" }, { v: "groups", l: "Grupos + play offs" }]} />
        <span className="hint"><Icon name="info" size={15} />{FORMAT_TEXT[f.format]}</span>
      </Card>
      {f.format === "groups" && (
        <Card title="Grupos y play offs" desc="Los grupos se arman al empezar, con quienes hicieron check-in, repartiendo por rango. Si no alcanzan 3 por grupo, se arman menos grupos.">
          <Count id="gc" label="Grupos" min={2} max={8} value={f.group_count} onValue={(n) => set("group_count", n)} unit="grupos" />
          <span className="lbl">Pasan a play offs</span>
          <Choice label="Pasan a play offs por grupo" value={f.group_advance} onChange={(v) => set("group_advance", v)}
            options={[1, 2, 3, 4].map((n) => ({ v: n, l: `${n} por grupo` }))} cols={2} />
          <span className="hint"><Icon name="info" size={15} />Con {f.expected} jugadores: grupos de hasta {Math.ceil(f.expected / Math.max(1, f.group_count))}, {groupStageRounds(f.expected, f.group_count)} rondas de grupos y {eliminationRounds(Math.min(f.expected, f.group_count * f.group_advance))} de play offs ({Math.min(f.expected, f.group_count * f.group_advance)} jugadores).</span>
        </Card>
      )}
      {f.format !== "single_elim" && f.format !== "groups" && (
        <Card title="Rondas suizas" desc={locked ? "Puedes ajustarlas a cuántos se inscriben; a los inscritos les avisamos del cambio." : "Cada jugador juega todas, gane o pierda. Se pueden ajustar mientras la inscripción esté abierta."}>
          <Count id="sr" label="Rondas suizas" min={1} max={12} value={f.swiss_rounds} onValue={(n) => set("swiss_rounds", n)} unit="rondas"
            hint={recRounds ? `Recomendado: ${recRounds}` : undefined} />
          <Toggle checked={f.auto_rounds ?? false} onChange={(v) => set("auto_rounds", v)} label="Ajustar a los inscritos al empezar"
            desc="Si llegan pocos, al empezar bajan las rondas (y el top cut si no alcanza) y avisamos a todos por aviso y correo. Nunca suben." />
        </Card>
      )}
      {f.format === "swiss_topcut" && (
        <Card title="Top cut" desc="Cuántos pasan a eliminación directa al terminar el suizo. Se puede ajustar mientras la inscripción esté abierta.">
          <Choice label="Top cut" value={f.top_cut} onChange={(v) => set("top_cut", v)}
            options={[2, 4, 8, 16].map((n) => ({ v: n, l: `Top ${n}` }))} />
        </Card>
      )}
      <Card title="Partidas por encuentro" desc="Al mejor de 3 es más justo, pero cada ronda dura casi el doble." locked={locked}>
        {f.format !== "single_elim" && (
          <>
            <span className="lbl">{f.format === "swiss" ? "Rondas" : f.format === "groups" ? "Grupos" : "Suizo"}</span>
            <Choice label="Partidas en el suizo" value={f.swiss_best_of} onChange={(v) => set("swiss_best_of", v)} disabled={locked}
              options={[{ v: 1, l: "Una partida" }, { v: 3, l: "Al mejor de 3" }]} />
          </>
        )}
        {f.format !== "swiss" && (
          <>
            <span className="lbl">{f.format === "single_elim" ? "Cada encuentro" : f.format === "groups" ? "Play offs" : "Top"}</span>
            <Choice label="Partidas en eliminación" value={f.top_best_of} onChange={(v) => set("top_best_of", v)} disabled={locked}
              options={[{ v: 1, l: "Una partida" }, { v: 3, l: "Al mejor de 3" }]} />
          </>
        )}
      </Card>
      <Card title="Ritmo">
        <Choice label="Ritmo" value={f.pace} onChange={(v) => set("pace", v)}
          options={[{ v: "en_vivo", l: "En vivo" }, { v: "jornadas", l: "Jornadas" }, { v: "ventana", l: "Ventana" }]} />
        <span className="hint"><Icon name="info" size={15} />{PACE_TEXT[f.pace]}</span>
        {f.pace === "ventana" && (
          <>
            <span className="lbl">Plazo por ronda</span>
            <Choice label="Plazo por ronda" value={f.windowHours} onChange={(v) => set("windowHours", v)} options={[{ v: 24, l: "24 horas" }, { v: 48, l: "48 horas" }]} />
            <Toggle checked={f.fixedTime ?? false} onChange={(v) => set("fixedTime", v)} label="Ronda diaria a hora fija"
              desc="Cada ronda sale a la hora de inicio y cierra a esa hora del día siguiente. Nada se adelanta aunque todos terminen antes." />
            <Toggle checked={!!f.playAt} onChange={(v) => set("playAt", v ? "20:00" : "")} label="Cada mesa sale con hora"
              desc="Los jugadores marcan sus horarios; el emparejamiento prefiere rivales con horario en común y la partida queda a la primera hora de los dos o, si no coinciden, a la hora base. Llega como invitación a su calendario." />
            {!!f.playAt && (
              <div className="fld" style={{ maxWidth: 200 }}>
                <label htmlFor="playAt">Hora base (centro de México)</label>
                <input id="playAt" className="inp mono" type="time" step={3600} value={f.playAt} onChange={(e) => set("playAt", e.target.value.slice(0, 5))} />
              </div>
            )}
          </>
        )}
        {f.pace === "jornadas" && (
          <div className="col" style={{ gap: 8 }}>
            {f.sessions.map((s, i) => (
              <div key={i} className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                <div className="fld" style={{ flex: "1 1 200px" }}><label htmlFor={`j${i}`}>Jornada {i + 1}</label><input id={`j${i}`} className="inp" type="datetime-local" value={s.startsAt} onChange={(e) => set("sessions", f.sessions.map((x, k) => (k === i ? { ...x, startsAt: e.target.value } : x)))} /></div>
                <div className="fld" style={{ flex: "1 1 110px", maxWidth: 160 }}><label htmlFor={`r${i}`}>Rondas</label><input id={`r${i}`} className="inp mono" value={s.rounds} onChange={(e) => set("sessions", f.sessions.map((x, k) => (k === i ? { ...x, rounds: e.target.value } : x)))} placeholder="1,2,3" /></div>
                <button type="button" className="ib" aria-label={`Quitar jornada ${i + 1}`} onClick={() => set("sessions", f.sessions.filter((_, k) => k !== i))}><Icon name="trash" size={18} /></button>
              </div>
            ))}
            <button type="button" className="btn g sm" onClick={() => set("sessions", [...f.sessions, { startsAt: f.sessions.at(-1)?.startsAt ?? f.starts_at, rounds: "" }])}><Icon name="plus" size={18} />Agregar jornada</button>
            <span className="hint"><Icon name="info" size={15} />
              {typed > 0 && typed < planned && completed.length
                ? `El torneo tiene ${planned} rondas${f.format === "single_elim" || f.format === "groups" ? " (con el cupo lleno)" : ""}. Las rondas ${typed + 1} a ${planned} (${f.format === "groups" ? "play offs" : f.format === "swiss_topcut" ? "top cut" : "finales"}) se juegan en la jornada ${completed.length}.`
                : `El torneo tiene ${planned} rondas${f.format === "single_elim" || f.format === "groups" ? " (con el cupo lleno)" : ""}. Las que no pongas al final se juegan en la última jornada.`}
            </span>
          </div>
        )}
      </Card>
    </>
  );

  const decks = (
    <>
      <Card title="Regla de mazo" locked={decksLocked}>
        <Choice label="Regla de mazo" value={f.deck_policy} onChange={(v) => set("deck_policy", v)} disabled={decksLocked}
          options={[{ v: "libre", l: "Libre" }, { v: "por_ronda", l: "Por ronda" }, { v: "fijo", l: "Fijo" }]} />
        <span className="hint"><Icon name="info" size={15} />{DECK_TEXT[f.deck_policy]}</span>
      </Card>
      <Card title="Mazos permitidos" desc="Con lista (2 o más), cada jugador elige su mazo con un botón: sin captura y sin revisión del staff, porque todos los de la lista están aprobados. Sin lista, sube captura y el staff la revisa." locked={decksLocked}>
        <textarea className="inp" rows={6} disabled={decksLocked} aria-label="Mazos permitidos, uno por línea" value={archText}
          placeholder={"Déjalo vacío para permitir cualquier mazo.\nEj.\nCharizard Entei\nSuicune Baxcalibur"}
          onChange={(e) => { setArchText(e.target.value); const list = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); setR({ allowedArchetypes: list.length ? list : undefined }); }} />
        <span className="xs">{(f.restrictions.allowedArchetypes ?? []).length ? `${f.restrictions.allowedArchetypes!.length} mazos, uno por línea.` : "Uno por línea."}</span>
      </Card>
      <details className="box n4 fcard fmore">
        <summary><span className="grow col" style={{ gap: 2 }}><b>Más restricciones</b><span className="sm">Sets, Pokémon ex, cartas prohibidas, rombos, promos y otra regla.</span></span><Icon name="right" size={20} /></summary>
        <div className="col" style={{ gap: 12, marginTop: 12 }}>
          <div className="fld"><label htmlFor="sets">Sets hasta</label><input id="sets" className="inp" value={f.restrictions.upToSetName ?? ""} onChange={(e) => setR({ upToSetName: e.target.value || undefined })} placeholder="Sin límite" disabled={decksLocked} /></div>
          <div className="fld"><label htmlFor="ex">Pokémon ex</label>
            <select id="ex" className="inp" disabled={decksLocked} value={f.restrictions.ex?.kind ?? "permitidos"} onChange={(e) => setR({ ex: e.target.value === "permitidos" ? undefined : { kind: e.target.value, count: e.target.value === "maximo" ? 2 : undefined } })}>
              <option value="permitidos">Permitidos</option><option value="sin_mega">Sin Mega ex</option><option value="prohibidos">Prohibidos</option><option value="solo_ex">Solo ex</option><option value="maximo">Máximo por mazo</option>
            </select>
          </div>
          {f.restrictions.ex?.kind === "maximo" && <div className="fld"><label htmlFor="exm">Máximo de ex</label><NumInput id="exm" className="inp" min={1} max={20} value={f.restrictions.ex.count ?? 2} onValue={(n) => setR({ ex: { kind: "maximo", count: n } })} disabled={decksLocked} /></div>}
          <div className="fld"><label htmlFor="ban">Cartas prohibidas (separadas por coma)</label><input id="ban" className="inp" disabled={decksLocked} value={banText} placeholder="Carta 1, Carta 2 (variante)" onChange={(e) => { setBanText(e.target.value); const list = e.target.value.split(",").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean); setR({ bannedCards: list.length ? list : undefined }); }} /></div>
          <div className="row wrap" style={{ gap: 16 }}>
            {([["onlyDiamondRarity", "Solo rareza de rombos"], ["noPromos", "Sin promos"]] as const).map(([k, l]) => (
              <label key={k} className="check"><input type="checkbox" disabled={decksLocked} checked={!!f.restrictions[k]} onChange={(e) => setR({ [k]: e.target.checked || undefined })} /><span className="cb">{f.restrictions[k] && <Icon name="check" size={16} weight={3} />}</span><span>{l}</span></label>
            ))}
          </div>
          <div className="fld"><label htmlFor="free">Otra regla (la revisa el juez)</label><input id="free" className="inp" disabled={decksLocked} value={f.restrictions.freeText ?? ""} maxLength={140} onChange={(e) => setR({ freeText: e.target.value || undefined })} /></div>
        </div>
      </details>
      {f.deck_policy === "libre" && Object.keys(f.restrictions).some((k) => k !== "reportOnly" && (f.restrictions as Record<string, unknown>)[k] !== undefined) && (
        <div className="box n4 col" style={{ gap: 8 }}>
          <Toggle checked={!!f.restrictions.reportOnly} onChange={(v) => setR({ reportOnly: v || undefined })}
            label="Sin registro de mazo" desc="Nadie sube captura. Si alguien rompe una restricción, su rival lo reporta con Llamar juez y el staff lo expulsa." />
          {!f.restrictions.reportOnly && <span className="hint"><Icon name="info" size={15} />Con restricciones, el mazo libre sube a “por ronda”: cada jugador sube captura antes de cada ronda y el staff la revisa.</span>}
        </div>
      )}
    </>
  );

  const live = f.pace !== "ventana";
  const table = (
    <>
      {!live && <Card title="Por ventana" desc="Cada pareja acuerda cuándo jugar dentro del plazo. Aquí solo ajustas cuánto tiene el rival para confirmar un resultado."><span /></Card>}
      {live && (
        <Card title="Check-in del torneo" desc="Cuánto antes del inicio pueden confirmar que llegaron. Quien no lo haga no se empareja.">
          <Choice label="Check-in" value={f.checkin_minutes} onChange={(v) => set("checkin_minutes", v)}
            options={withValue([15, 30, 45, 60].map((n) => ({ v: n, l: `${n} min` })), f.checkin_minutes, (n) => `${n} min`)} />
        </Card>
      )}
      {live && (
        <Card title="Tiempo por ronda" desc={`Recomendado: ${f.swiss_best_of === 3 ? 50 : 25} min con ${f.swiss_best_of === 3 ? "al mejor de 3" : "una partida"}. Al acabar el reloj, el staff decide las mesas abiertas.`}>
          <Choice label="Tiempo por ronda" value={f.round_minutes} onChange={(v) => set("round_minutes", v)}
            options={withValue([{ v: "", l: "Recomendado" }, { v: "30", l: "30 min" }, { v: "40", l: "40 min" }, { v: "60", l: "60 min" }], f.round_minutes, (v) => `${v} min`)} cols={2} />
        </Card>
      )}
      {(live || !!f.playAt) && (
        <Card title="Llegada a la mesa" desc={live ? "Después de este tiempo, quien sí llegó puede reclamar la victoria por ausencia. Antes se le avisa al que falta." : "Minutos después de la hora de la partida: quien sí llegó puede reclamar la victoria por ausencia."}>
          <Choice<number | "juez"> label="Llegada a la mesa" value={f.noshow_minutes ?? "juez"} onChange={(v) => set("noshow_minutes", v === "juez" ? null : v)}
            options={withValue<number | "juez">([{ v: 5, l: "5 min" }, { v: 10, l: "10 min" }, { v: 15, l: "15 min" }, { v: "juez", l: "Juez" }], f.noshow_minutes ?? "juez", (v) => `${v} min`)} />
          {f.noshow_minutes === null && <span className="hint"><Icon name="info" size={15} />Sin límite: las ausencias siempre las decide el juez.</span>}
        </Card>
      )}
      <Card title="Confirmar resultado" desc="Tiempo del rival para confirmar o disputar; después se confirma solo.">
        <Choice label="Confirmar resultado" value={f.confirm_minutes} onChange={(v) => set("confirm_minutes", v)}
          options={withValue(live ? [{ v: "", l: "5 min" }, { v: "3", l: "3 min" }, { v: "10", l: "10 min" }] : [{ v: "", l: "60 min" }, { v: "30", l: "30 min" }, { v: "120", l: "2 horas" }], f.confirm_minutes, (v) => `${v} min`)} />
      </Card>
      {live && (
        <Card title="Avance de rondas">
          <Toggle checked={f.auto_advance} onChange={(v) => set("auto_advance", v)} label="Automático"
            desc="La siguiente ronda sale 1 minuto después de que confirma la última mesa, si no hay casos abiertos. Puedes detenerla en el Panel." />
        </Card>
      )}
    </>
  );

  const signup = (
    <>
      <Card title="Cupo" desc="Cuando se llena, los demás entran a lista de espera y suben solos si alguien se baja.">
        <Count id="cap" label="Cupo" min={2} max={256} value={f.capacity} onValue={(n) => set("capacity", n)} unit="lugares" />
      </Card>
      <Card title="Acceso">
        <Toggle checked={f.invite_only} onChange={(v) => set("invite_only", v)} label="Solo con invitación" desc="No aparece en la lista de torneos; entra quien tenga el código o el QR." />
        {!f.invite_only && (
          <>
            <span className="lbl">Inscripción prioritaria</span>
            <Choice label="Inscripción prioritaria" value={f.priority_hours ?? 0} onChange={(v) => set("priority_hours", v)} cols={3}
              options={[{ v: 0, l: "Sin prioridad" }, { v: 24, l: "24 horas" }, { v: 48, l: "48 horas" }]} />
            <span className="xs">Al publicar, solo quien invitó a 2 amigos que ya jugaron puede inscribirse durante ese tiempo; después abre para todos. Úsalo cuando esperes que el cupo se llene.</span>
          </>
        )}
        <span className="lbl">Rango mínimo</span>
        <Choice label="Rango mínimo" value={f.min_rank} onChange={(v) => set("min_rank", v)} cols={3}
          options={RANK_NAMES.slice(0, 6).map((r, i) => ({ v: i, l: i === 0 ? "Ninguno" : r }))} />
        <span className="lbl">Medallas Top requeridas</span>
        <Choice label="Medallas Top requeridas" value={f.req_medals} onChange={(v) => set("req_medals", v)} cols={3}
          options={[{ v: 0, l: "Ninguna" }, { v: 1, l: "1" }, { v: 2, l: "2" }, { v: 3, l: "3" }, { v: 5, l: "5" }]} />
        {f.req_medals > 0 && (
          <Choice label="De torneos" value={f.req_medals_category} onChange={(v) => set("req_medals_category", v)} cols={3}
            options={[{ v: "comunitario", l: "Comunitario o más" }, { v: "clasificatorio", l: "Clasificatorio o más" }, { v: "mayor", l: "Mayor" }]} />
        )}
        {f.req_medals > 0 && <span className="xs">Cuentan las medallas de campeón y top de esta temporada.{f.min_rank > 0 ? " Con rango y medallas, basta cumplir uno." : ""}</span>}
      </Card>
      <Card title="Premios" desc="Opcional. Los entrega el organizador; Reta no cobra ni maneja dinero.">
        {f.prize_list.map((p, i) => {
          const upd = (patch: Partial<Prize>) => set("prize_list", f.prize_list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div key={i} className="box card n4 col" style={{ gap: 10, boxShadow: "inset 3px 0 0 var(--lime)" }}>
              <div className="row between">
                <b className="sm" style={{ color: "var(--ink)" }}>Premio {i + 1}</b>
                <button type="button" className="ib" aria-label={`Quitar premio ${i + 1}`} onClick={() => set("prize_list", f.prize_list.filter((_, j) => j !== i))}><Icon name="trash" size={20} /></button>
              </div>
              <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                <div className="fld" style={{ flex: "1 1 140px" }}><label htmlFor={`pp${i}`}>Lugar</label>
                  <select id={`pp${i}`} className="inp" value={p.place} onChange={(e) => upd({ place: e.target.value })}>{PRIZE_PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                <div className="fld" style={{ flex: "1 1 140px" }}><label htmlFor={`pk${i}`}>Tipo</label>
                  <select id={`pk${i}`} className="inp" value={p.kind} onChange={(e) => upd({ kind: e.target.value })}>{PRIZE_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></div>
              </div>
              <div className="fld"><label htmlFor={`pd${i}`}>Qué se lleva</label>
                <input id={`pd${i}`} className="inp" maxLength={80} value={p.detail} placeholder={PRIZE_KIND[p.kind]?.hint} onChange={(e) => upd({ detail: e.target.value })} /></div>
              <span className="flabel">Cómo se escoge</span>
              <Choice label={`Cómo se escoge el premio ${i + 1}`} value={p.choice ?? "none"} onChange={(v) => upd({ choice: v })} cols={1}
                options={PRIZE_CHOICES.map(([v, l]) => ({ v, l }))} />
              {p.choice === "lista" && (
                <div className="fld"><label htmlFor={`po${i}`}>Opciones (de 2 a 12, una por línea)</label>
                  <textarea id={`po${i}`} className="inp" rows={4} value={p.optionsText ?? (p.options ?? []).join("\n")} onChange={(e) => upd({ optionsText: e.target.value })} placeholder={"Ej.\nCarta ★★ 1\nCarta ★★ 2"} /></div>
              )}
              {p.choice === "libre" && <span className="xs">El ganador escribe el nombre de la carta que quiere (sin datos de contacto). Asegúrate de poder entregar cualquiera.</span>}
              <span className="flabel">Fotos (opcional, hasta 3)</span>
              {!!p.images?.length && (
                <div className="row wrap" style={{ gap: 8 }}>
                  {p.images.map((path, k) => (
                    <span key={path} className="col" style={{ gap: 4, alignItems: "center" }}>
                      <PrizePhotos paths={[path]} urls={photoUrls} label={`premio ${i + 1}`} />
                      {!photoUrls[path] && <span className="prize-ph empty" aria-hidden="true"><Icon name="img" size={20} /></span>}
                      <button type="button" className="ib" aria-label={`Quitar foto ${k + 1} del premio ${i + 1}`} onClick={() => upd({ images: p.images!.filter((x) => x !== path) })}><Icon name="trash" size={18} /></button>
                    </span>
                  ))}
                </div>
              )}
              {(p.images?.length ?? 0) < 3 && (
                <ImageUpload bucket="premios" folder={userId} pickId={`premio-${i}`} label={p.images?.length ? "Agregar otra foto" : "Agregar foto"} small
                  onUploaded={(path, preview) => { setPhotoUrls((m) => ({ ...m, [path]: preview })); upd({ images: [...(p.images ?? []), path] }); }} />
              )}
              <span className="xs">Por ejemplo, la captura de las cartas que se pueden elegir. Solo las ven jugadores con sesión iniciada.</span>
            </div>
          );
        })}
        {f.prize_list.length < 12 && (
          <button type="button" className="btn g" onClick={() => set("prize_list", [...f.prize_list, { place: f.prize_list.length === 0 ? "1" : f.prize_list.length === 1 ? "2" : "top4", kind: "carta", detail: "" }])}>
            <Icon name="plus" size={18} />Agregar premio
          </button>
        )}
        {f.prize_list.some((x) => x.kind === "dinero") && <p className="xs" style={{ margin: 0 }}>Si cobras inscripción y das premios en dinero, revisa las reglas de concursos de tu país. El dinero se entrega fuera de la app.</p>}
        {f.prize_list.some((x) => x.kind === "carta") && <p className="xs" style={{ margin: 0 }}>Por intercambio en Pocket: revisa que puedas intercambiar esas cartas. Reta no puede verificarlo.</p>}
      </Card>
      {f.prize_list.length > 0 && (
        <Card title="Plazo de entrega" desc="Horas después de terminar el torneo.">
          <Choice label="Plazo de entrega" value={f.prize_hours} onChange={(v) => set("prize_hours", v)}
            options={withValue([24, 48, 72].map((n) => ({ v: n, l: `${n} h` })), f.prize_hours, (n) => `${n} h`)} />
        </Card>
      )}
      <Card title="Medalla del torneo" desc="Cada jugador que termina recibe la medalla de este torneo, numerada por su lugar final. La base la da la categoría; tú eliges la gema y el degradado de campeón.">
        <Toggle checked={!!f.event_badge} onChange={(v) => setF((x) => ({ ...x, event_badge: v ? { name: x.name.slice(0, 22), subtitle: "" } : null, medal: null }))}
          label="Torneo especial" desc="Medalla con estrella doble, listón y constelación. Para eventos que se anuncian aparte." />
        {f.event_badge && (
          <>
            <div className="fld"><label htmlFor="evn">Nombre de la medalla</label>
              <input id="evn" className="inp" maxLength={22} value={f.event_badge.name} onChange={(e) => set("event_badge", { ...f.event_badge!, name: e.target.value })} placeholder="Ej. Copa Pioneros" /></div>
            <div className="fld"><label htmlFor="evs">Subtítulo (opcional)</label>
              <input id="evs" className="inp" maxLength={32} value={f.event_badge.subtitle} onChange={(e) => set("event_badge", { ...f.event_badge!, subtitle: e.target.value })} placeholder="Ej. Reta Uno · diciembre 2026" /></div>
          </>
        )}
        <MedalPicker category={f.category} special={!!f.event_badge} value={f.medal} used={usedGems} onChange={(v) => set("medal", v)} />
      </Card>
      <Card title="Cómo y cuándo se entregan" desc="Por ejemplo, por intercambio en el juego o por transferencia, y por dónde contactas al ganador.">
        <textarea className="inp" aria-label="Cómo y cuándo se entregan los premios" maxLength={200} value={f.prizes} onChange={(e) => set("prizes", e.target.value)} placeholder="Ej. Por intercambio en el juego dentro de las 48 h siguientes al torneo" />
      </Card>
      <Card title="Notas para los jugadores" desc="Sin datos de contacto ni enlaces.">
        <textarea className="inp" aria-label="Notas para los jugadores" maxLength={1000} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Card>
    </>
  );

  const dateText = (() => {
    const iso = f.pace === "jornadas" ? f.sessions[0]?.startsAt : f.starts_at;
    if (!iso) return "";
    return new Date(iso).toLocaleString("es-MX", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  })();
  const review = (
    <>
      <section className="box n4 fcard">
        <span className="lbl">Así lo verán los jugadores</span>
        <h3 style={{ fontSize: 20 }}>{f.name || "Sin nombre"}</h3>
        <span className="sm">{CATEGORY[f.category]?.label} · {dateText} · {f.capacity} lugares{f.invite_only ? " · solo con invitación" : ""}</span>
      </section>
      <TournamentGuide guide={tournamentGuide({
        format: f.format, swiss_rounds: f.swiss_rounds, top_cut: f.format === "swiss_topcut" ? f.top_cut : 0, swiss_best_of: f.swiss_best_of, top_best_of: f.top_best_of,
        deck_policy: f.deck_policy, restrictions: f.restrictions as Record<string, unknown>,
        pace: { kind: f.pace, windowHours: f.windowHours, fixed: f.fixedTime, ...(f.pace === "ventana" && f.playAt ? { playAt: f.playAt } : {}) },
        starts_at: f.pace === "jornadas" && f.sessions[0]?.startsAt ? new Date(f.sessions[0].startsAt).toISOString() : f.starts_at ? new Date(f.starts_at).toISOString() : null,
        round_minutes: f.round_minutes ? Number(f.round_minutes) : null, noshow_minutes: f.noshow_minutes, confirm_minutes: f.confirm_minutes ? Number(f.confirm_minutes) : null,
        checkin_minutes: f.checkin_minutes, auto_advance: f.auto_advance, auto_rounds: f.auto_rounds, group_count: f.group_count, group_advance: f.group_advance,
        category: f.category, capacity: f.capacity, prize_list: f.prize_list, prize_hours: f.prize_hours, prizes: f.prizes,
        event_badge: f.event_badge?.name.trim() ? { name: f.event_badge.name.trim(), premium_top: 4 } : null,
        min_rank: f.min_rank, req_medals: f.req_medals, req_medals_category: f.req_medals_category,
      })} open={["calendario"]} />
      <section className="box n4 fcard" style={{ boxShadow: "inset 0 0 0 2px var(--warn)" }}>
        <div className="row warn" style={{ gap: 8 }}><Icon name="warn" size={18} /><b>Al publicar ya no podrás cambiar</b></div>
        <ul className="sm" style={{ margin: 0, paddingLeft: 18 }}>
          {lockedOnPublish({ ...f, restrictions: f.restrictions as Record<string, unknown> }).map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="sm" style={{ margin: 0 }}>Fecha, cupo, notas y premios sí se pueden editar mientras la inscripción esté abierta.</p>
        {["clasificatorio", "mayor"].includes(f.category) && !superadmin && <p className="sm" style={{ margin: 0 }}>Al publicarlo queda en espera de la aprobación del superadmin.</p>}
      </section>
      <p className="sm" style={{ margin: 0 }}>¿Algo mal? Toca cualquier paso en la barra de arriba para regresar.</p>
    </>
  );

  const sections = [basics, format, decks, table, signup];
  const foot = (
    <div className="tform-foot n4">
      {error && <div className="banner err n4" role="alert"><Icon name="warn" size={18} />{error}</div>}
      <div className="row cyan sm" style={{ gap: 6 }}><Icon name="clock" size={16} /><span>Duración estimada</span><b className="mono" style={{ marginLeft: "auto" }}>{estimate}{f.pace === "ventana" ? "" : ` · ${f.expected} jugadores`}</b></div>
      {!creating ? (
        <button className="btn p" disabled={pending} onClick={() => submit(false)}>{pending ? "Guardando…" : "Guardar cambios"}</button>
      ) : step < STEPS.length - 1 ? (
        <div className="row" style={{ gap: 10 }}>
          {step > 0 && <button type="button" className="btn g grow" onClick={() => go(step - 1)}>Atrás</button>}
          <button type="button" className="btn p grow" style={{ flex: 1.3 }} onClick={() => go(step + 1)}>{step === STEPS.length - 2 ? "Revisar" : "Siguiente"}<Icon name="right" size={18} /></button>
        </div>
      ) : (
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn g grow" disabled={pending} onClick={() => submit(false)}>Guardar borrador</button>
          <button type="button" className="btn p grow" style={{ flex: 1.3 }} disabled={pending} onClick={() => submit(true)}><Icon name="check" size={18} />{pending ? "Creando…" : "Publicar torneo"}</button>
        </div>
      )}
    </div>
  );

  if (creating) {
    return (
      <div className="tform">
        <nav className="steps" aria-label="Pasos para crear el torneo">
          {STEPS.map((s, i) => (
            <button key={s} type="button" className={i < step ? "done" : i === step ? "on" : ""} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              <span className="l"><span className="mono">{i + 1}</span> {s}</span>
            </button>
          ))}
        </nav>
        <div className="row between" style={{ gap: 8 }}>
          <h2 className="t2" style={{ margin: 0 }}>{STEPS[step]}</h2>
          <span className="lbl">Paso {step + 1} de {STEPS.length}</span>
        </div>
        {step < 5 ? sections[step] : review}
        {foot}
      </div>
    );
  }

  // Editar: una sola página, cada sección plegable con su resumen.
  const summaries = [
    `${f.name} · ${CATEGORY[f.category]?.label} · ${dateText}`,
    `${f.format === "single_elim" ? "Eliminación" : f.format === "groups" ? `${f.group_count} grupos · pasan ${f.group_advance}` : `Suizo ${f.swiss_rounds} rondas`}${f.format === "swiss_topcut" ? ` · Top ${f.top_cut}` : ""} · ${f.pace === "en_vivo" ? "En vivo" : f.pace === "jornadas" ? "Jornadas" : "Ventana"}`,
    `${f.deck_policy === "fijo" ? "Fijo" : f.deck_policy === "por_ronda" ? "Por ronda" : "Libre"}${(f.restrictions.allowedArchetypes ?? []).length ? ` · ${f.restrictions.allowedArchetypes!.length} mazos permitidos` : ""}`,
    live ? `Check-in ${f.checkin_minutes} min · Llegada ${f.noshow_minutes ? `${f.noshow_minutes} min` : "juez"} · Avance ${f.auto_advance ? "automático" : "manual"}` : "Confirmación del rival",
    `${f.capacity} lugares · ${f.invite_only ? "Con invitación" : "Abierto"}${!f.invite_only && f.priority_hours ? ` · prioridad ${f.priority_hours} h` : ""} · ${f.prize_list.length} premios`,
  ];
  const lockedSec = [false, false, !!locked, false, false];
  return (
    <div className="tform">
      {STEPS.slice(0, 5).map((s, i) => (
        <details key={s} className="box n4 fsec" open={i === 0}>
          <summary>
            <span className="grow col" style={{ gap: 2, minWidth: 0 }}><b>{s}</b><span className="sm ell">{summaries[i]}</span></span>
            {lockedSec[i] ? <span className="pill o"><Icon name="lock" size={14} />Bloqueado</span> : <span className="cyan sm" style={{ fontWeight: 700 }}>Editar</span>}
            <Icon name="right" size={20} />
          </summary>
          <div className="col" style={{ gap: 12, marginTop: 12 }}>{sections[i]}</div>
        </details>
      ))}
      {foot}
    </div>
  );
}
