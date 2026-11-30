"use client";
import { NumInput } from "@/components/NumInput";
import { useMemo, useState, useTransition } from "react";
import { PR_RULES, estimateTournamentMinutes, estimateWindowDays, recommendedSwissRounds, recommendedTopCut } from "@reta/torneo";
import { createTournament, updateTournament } from "@/actions/staff";
import { useToast } from "@/components/client";
import { Icon } from "@/components/Icon";
import { CATEGORY, PRIZE_CHOICES, PRIZE_KIND, PRIZE_KINDS, PRIZE_PLACES, type Prize } from "@/lib/game";
import { RANK_NAMES } from "@/lib/ranks";
import { describeRestrictions, type Restrictions } from "@/lib/restrictions";

type Session = { startsAt: string; rounds: string };
export type FormValue = {
  name: string; club: string; category: string; format: string; swiss_rounds: number; top_cut: number; swiss_best_of: number; top_best_of: number;
  pace: string; windowHours: number; sessions: Session[]; starts_at: string; checkin_minutes: number; capacity: number; deck_policy: string;
  restrictions: Restrictions; min_rank: number; prizes: string; notes: string; round_minutes: string; expected: number; invite_only: boolean; prize_list: Prize[]; prize_hours: number; auto_advance: boolean; noshow_minutes: number | null;
};

const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function defaultForm(): FormValue {
  const d = new Date(Date.now() + 2 * 86400000); d.setHours(18, 0, 0, 0);
  return {
    name: "", club: "", category: "comunitario", format: "swiss_topcut", swiss_rounds: 5, top_cut: 4, swiss_best_of: 1, top_best_of: 3,
    pace: "en_vivo", windowHours: 24, sessions: [{ startsAt: toLocal(d), rounds: "1,2,3" }], starts_at: toLocal(d), checkin_minutes: 30, capacity: 32,
    deck_policy: "por_ronda", restrictions: {}, min_rank: 0, prizes: "", notes: "", round_minutes: "", expected: 24, invite_only: false, prize_list: [], prize_hours: 48, auto_advance: true, noshow_minutes: 10,
  };
}

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

/** Explicaciones del ícono de información de cada campo. */
const m = PR_RULES.multiplier;
const INFO: Record<string, [string, string][]> = {
  nombres: [
    ["Nombre del torneo", "Sin marcas como Pokémon, Nintendo o PTCG, y sin palabras que lo hagan parecer oficial: oficial, regional, nacional o mundial."],
    ["Club u organización", "Puede llevar Pokémon (por ejemplo, Pokémon León), pero no Nintendo, The Pokémon Company, Play! Pokémon ni oficial, regional, nacional o mundial."],
    ["Todos los textos", "Sin groserías ni datos de contacto: teléfonos, correos, enlaces o usuarios de otras redes."],
    ["Tu responsabilidad", "Respondes por los nombres y textos de tu torneo. Reta puede cambiarlos si confunden o si recibe una queja, y te avisa."],
  ],
  categoria: [
    ["Casual", "Para jugar por diversión. No da PR ni medallas."],
    ["Comunitario", `La liga de tu comunidad. PR ×${m.comunitario} y medallas si hay al menos ${PR_RULES.minAccountPlayers} jugadores con cuenta.`],
    ["Clasificatorio", `Más competitivo. PR ×${m.clasificatorio}. Lo aprueba el superadmin antes de abrir inscripción.`],
    ["Mayor", `Los eventos grandes de la temporada. PR ×${m.mayor}. Lo aprueba el superadmin.`],
  ],
  formato: [
    ["Suizo + top cut", "Todos juegan las rondas suizas contra rivales con puntos parecidos, sin repetir. Al final, los mejores pasan a eliminación directa."],
    ["Solo suizo", "Todos juegan todas las rondas. Gana quien sume más puntos; los empates se rompen por la fuerza de los rivales."],
    ["Eliminación directa", "Quien pierde, sale. Rápido, pero la mitad de los jugadores se va en la primera ronda."],
  ],
  numeros: [
    ["Jugadores esperados", "Solo sirve para recomendar rondas y calcular la duración. No limita nada."],
    ["Rondas suizas", "Se recomiendan solas según los jugadores esperados. Puedes cambiarlas."],
    ["Top cut", "Cuántos jugadores pasan a eliminación directa al terminar el suizo."],
    ["Cupo", "Máximo de inscritos. Los demás entran a lista de espera y suben solos si alguien se baja."],
  ],
  partidas: [
    ["Bo1", "Una sola partida decide el encuentro. Rondas más cortas."],
    ["Bo3", "Al mejor de tres: gana quien gane dos partidas. Más justo, pero cada ronda dura casi el doble."],
  ],
  ritmo: [
    ["En vivo", "Todos juegan al mismo tiempo en una sola sesión, con reloj por ronda. Ideal para una tarde."],
    ["Por jornadas", "El torneo se reparte en varias sesiones en días distintos (por ejemplo, rondas 1 a 3 el sábado y 4 a 5 el domingo). Cada jornada se juega en vivo y abre su check-in 30 minutos antes."],
    ["Por ventana", "No hay hora fija: cada ronda dura 24 o 48 horas y cada pareja acuerda cuándo jugar dentro del plazo. Ideal para ligas largas o jugadores con horarios distintos."],
  ],
  envivo: [
    ["Check-in", "Cuántos minutos antes del inicio se abre. Quien no lo haga no se empareja."],
    ["Minutos por ronda", "Si lo dejas vacío: 25 en Bo1 y 50 en Bo3. Al acabar el reloj, el staff decide las mesas abiertas."],
  ],
  mazo: [
    ["Libre", "Nadie declara mazo. Cada quien juega lo que quiera."],
    ["Por ronda", "Antes de cada ronda, cada jugador sube la captura del mazo que va a usar. El staff la revisa."],
    ["Fijo", "Cada jugador declara un solo mazo para todo el torneo."],
  ],
  restricciones: [
    ["Sets hasta", "Solo se permiten cartas hasta esa expansión. Déjalo vacío para no limitar."],
    ["Pokémon ex", "Permitidos, sin Mega ex, prohibidos, solo ex o un máximo por mazo."],
    ["Revisión", "Con cualquier restricción, el mazo se declara por ronda para que el staff pueda revisarlo."],
  ],
};

function InfoLabel({ k, text, htmlFor, open, setOpen }: { k: string; text: string; htmlFor?: string; open: string | null; setOpen: (k: string | null) => void }) {
  const on = open === k;
  return (
    <>
      <span className="row" style={{ gap: 2, alignItems: "center" }}>
        {htmlFor ? <label htmlFor={htmlFor} className="flabel">{text}</label> : <span className="flabel">{text}</span>}
        <button type="button" className="infob" aria-label={`Qué significa: ${text}`} aria-expanded={on} aria-controls={`info-${k}`} onClick={() => setOpen(on ? null : k)}>
          <Icon name="info" size={18} />
        </button>
      </span>
      {on && (
        <dl id={`info-${k}`} className="tipbox">
          {INFO[k]!.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
        </dl>
      )}
    </>
  );
}

export function TournamentForm({ initial, id, locked, superadmin }: { initial?: FormValue; id?: string; locked?: boolean; superadmin?: boolean }) {
  const [f, setF] = useState<FormValue>(initial ?? defaultForm());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const il = { open: info, setOpen: setInfo };
  const toast = useToast();
  const set = <K extends keyof FormValue>(k: K, v: FormValue[K]) => setF((x) => ({ ...x, [k]: v }));
  const setR = (patch: Partial<Restrictions>) => setF((x) => ({ ...x, restrictions: { ...x.restrictions, ...patch } }));
  const rules = describeRestrictions(f.restrictions);
  const [archText, setArchText] = useState((f.restrictions.allowedArchetypes ?? []).join("\n"));
  const effPolicy = f.deck_policy === "libre" && rules.length ? "por_ronda" : f.deck_policy;

  const estimate = useMemo(() => {
    const top = f.format === "swiss_topcut" ? f.top_cut : f.format === "single_elim" ? f.expected : 0;
    const swiss = f.format === "single_elim" ? 0 : f.swiss_rounds;
    if (f.pace === "ventana") return `${estimateWindowDays({ swissRounds: swiss, topCut: top, windowHours: f.windowHours })} días`;
    const mins = estimateTournamentMinutes({ players: Math.max(2, f.expected), swissBestOf: f.swiss_best_of as 1 | 3, topCut: top, topCutBestOf: f.top_best_of as 1 | 3 });
    return `≈ ${(mins / 60).toFixed(1)} h`;
  }, [f]);

  function payload(): Record<string, unknown> {
    const pace = f.pace === "ventana" ? { kind: "ventana", windowHours: f.windowHours }
      : f.pace === "jornadas" ? { kind: "jornadas", sessions: f.sessions.map((s) => ({ startsAt: new Date(s.startsAt).toISOString(), rounds: s.rounds.split(/[,\s]+/).map(Number).filter(Boolean) })) }
      : { kind: "en_vivo" };
    const startsAt = f.pace === "jornadas" && f.sessions[0] ? new Date(f.sessions[0].startsAt) : new Date(f.starts_at);
    const base: Record<string, unknown> = {
      name: f.name, club: f.club, swiss_rounds: f.swiss_rounds, top_cut: f.top_cut, swiss_best_of: f.swiss_best_of, top_best_of: f.top_best_of,
      pace, starts_at: startsAt.toISOString(), checkin_minutes: f.checkin_minutes, capacity: f.capacity, min_rank: f.min_rank,
      prizes: f.prizes, notes: f.notes, round_minutes: f.round_minutes, invite_only: f.invite_only,
      prize_hours: f.prize_hours, auto_advance: f.auto_advance, noshow_minutes: f.noshow_minutes,
      prize_list: f.prize_list.filter((x) => x.detail.trim()).map(({ optionsText, ...x }) => {
        const choice = x.choice ?? "none";
        const options = choice === "lista" ? (optionsText ?? (x.options ?? []).join("\n")).split("\n").map((o) => o.trim()).filter(Boolean) : undefined;
        return { place: x.place, kind: x.kind, detail: x.detail.trim(), ...(choice !== "none" ? { choice } : {}), ...(options ? { options } : {}) };
      }),
    };
    if (!locked) Object.assign(base, { category: f.category, format: f.format, deck_policy: f.deck_policy, restrictions: f.restrictions });
    return base;
  }

  function submit(publish: boolean) {
    setError(null);
    if (f.name.trim().length < 3) return setError("Ponle nombre al torneo.");
    if (f.prize_list.some((x) => !x.detail.trim())) return setError("Describe cada premio o quita los que estén vacíos.");
    const badList = f.prize_list.find((x) => x.choice === "lista" && (x.optionsText ?? (x.options ?? []).join("\n")).split("\n").filter((o) => o.trim()).length < 2);
    if (badList) return setError(`“${badList.detail || "Un premio"}”: pon al menos 2 opciones, una por línea.`);
    start(async () => {
      const r = id ? await updateTournament(id, payload()) : await createTournament(payload(), publish);
      if (r && !r.ok) return setError(r.error);
      if (id) toast({ tone: "ok", text: "Cambios guardados." });
    });
  }

  return (
    <div className="grid2">
      <div className="col" style={{ gap: 18 }}>
        <section className="col" style={{ gap: 12 }}>
          <span className="lbl">Lo básico</span>
          <div className="grid2" style={{ gridTemplateColumns: "1.4fr 1fr" }}>
            <div className="fld"><InfoLabel k="nombres" text="Nombre" htmlFor="n" {...il} /><input id="n" className="inp" value={f.name} maxLength={60} onChange={(e) => set("name", e.target.value)} placeholder="Copa Nocturna #13" /></div>
            <div className="fld"><label htmlFor="c">Club u organización</label><input id="c" className="inp" value={f.club} maxLength={40} onChange={(e) => set("club", e.target.value)} /></div>
          </div>
          <div className="fld"><InfoLabel k="categoria" text="Categoría" {...il} />
            <Seg label="Categoría" value={f.category} onChange={(v) => !locked && set("category", v)} options={Object.entries(CATEGORY).map(([k, v]) => [k, `${v.label} · ${v.pr}`])} />
            {["clasificatorio", "mayor"].includes(f.category) && !superadmin && <span className="hint"><Icon name="info" size={15} />Clasificatorios y Mayores esperan la aprobación del superadmin.</span>}
          </div>
        </section>

        <section className="col" style={{ gap: 12 }}>
          <span className="lbl">Formato y ritmo</span>
          <InfoLabel k="formato" text="Formato" {...il} />
          <Seg label="Formato" value={f.format} onChange={(v) => !locked && set("format", v)} options={[["swiss_topcut", "Suizo + top cut"], ["swiss", "Solo suizo"], ["single_elim", "Eliminación directa"]]} />
          <InfoLabel k="numeros" text="Jugadores, rondas y cupo" {...il} />
          <div className="grid4">
            <div className="fld"><label htmlFor="exp">Jugadores esperados</label><NumInput id="exp" className="inp" min={2} max={256} value={f.expected}
              onValue={(n) => { setF((x) => ({ ...x, expected: n, swiss_rounds: recommendedSwissRounds(n) || x.swiss_rounds, top_cut: x.format === "swiss_topcut" ? (recommendedTopCut(n) || 4) : x.top_cut })); }} /></div>
            {f.format !== "single_elim" && <div className="fld"><label htmlFor="sr">Rondas suizas</label><NumInput id="sr" className="inp" min={1} max={12} value={f.swiss_rounds} onValue={(n) => set("swiss_rounds", n)} /></div>}
            {f.format === "swiss_topcut" && <div className="fld"><label htmlFor="tc">Top cut</label><select id="tc" className="inp" value={f.top_cut} onChange={(e) => set("top_cut", Number(e.target.value))}>{[2, 4, 8, 16].map((n) => <option key={n} value={n}>Top {n}</option>)}</select></div>}
            <div className="fld"><label htmlFor="cap">Cupo</label><NumInput id="cap" className="inp" min={2} max={256} value={f.capacity} onValue={(n) => set("capacity", n)} /></div>
          </div>
          <InfoLabel k="partidas" text="Bo1 o Bo3" {...il} />
          <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            {f.format !== "single_elim" && <div className="fld"><span className="flabel">Partidas del suizo</span><Seg label="Partidas del suizo" value={f.swiss_best_of} onChange={(v) => set("swiss_best_of", v)} options={[[1, "Bo1"], [3, "Bo3"]]} /></div>}
            {f.format !== "swiss" && <div className="fld"><span className="flabel">Partidas de eliminación</span><Seg label="Partidas de eliminación" value={f.top_best_of} onChange={(v) => set("top_best_of", v)} options={[[1, "Bo1"], [3, "Bo3"]]} /></div>}
          </div>
          <InfoLabel k="ritmo" text="Ritmo" {...il} />
          <Seg label="Ritmo" value={f.pace} onChange={(v) => set("pace", v)} options={[["en_vivo", "En vivo"], ["jornadas", "Por jornadas"], ["ventana", "Por ventana"]]} />
          <span className="hint"><Icon name="info" size={15} />{INFO.ritmo!.find(([t]) => t === { en_vivo: "En vivo", jornadas: "Por jornadas", ventana: "Por ventana" }[f.pace])?.[1]}</span>
          {f.pace === "en_vivo" && <InfoLabel k="envivo" text="Check-in y reloj" {...il} />}
          {f.pace === "en_vivo" && (
            <div className="grid3">
              <div className="fld"><label htmlFor="st">Inicio</label><input id="st" className="inp" type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} /></div>
              <div className="fld"><label htmlFor="ci">Check-in (min antes)</label><NumInput id="ci" className="inp" min={5} max={180} value={f.checkin_minutes} onValue={(n) => set("checkin_minutes", n)} /></div>
              <div className="fld"><label htmlFor="rm">Minutos por ronda</label><input id="rm" className="inp" type="text" inputMode="numeric" pattern="[0-9]*" placeholder={f.swiss_best_of === 3 ? "50" : "25"} value={f.round_minutes} onChange={(e) => set("round_minutes", e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3))} /></div>
            </div>
          )}
          {f.pace === "ventana" && (
            <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <div className="fld"><label htmlFor="st2">Empieza</label><input id="st2" className="inp" type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} /></div>
              <div className="fld"><span className="flabel">Plazo por ronda</span><Seg label="Plazo por ronda" value={f.windowHours} onChange={(v) => set("windowHours", v)} options={[[24, "24 h"], [48, "48 h"]]} /></div>
            </div>
          )}
          {f.pace === "jornadas" && (
            <div className="col">
              {f.sessions.map((s, i) => (
                <div key={i} className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                  <div className="fld" style={{ flex: "1 1 200px" }}><label htmlFor={`j${i}`}>Jornada {i + 1}</label><input id={`j${i}`} className="inp" type="datetime-local" value={s.startsAt} onChange={(e) => set("sessions", f.sessions.map((x, k) => (k === i ? { ...x, startsAt: e.target.value } : x)))} /></div>
                  <div className="fld" style={{ flex: "1 1 110px", maxWidth: 160 }}><label htmlFor={`r${i}`}>Rondas</label><input id={`r${i}`} className="inp mono" value={s.rounds} onChange={(e) => set("sessions", f.sessions.map((x, k) => (k === i ? { ...x, rounds: e.target.value } : x)))} placeholder="1,2,3" /></div>
                  <button type="button" className="ib" aria-label="Quitar jornada" onClick={() => set("sessions", f.sessions.filter((_, k) => k !== i))}><Icon name="trash" size={18} /></button>
                </div>
              ))}
              <button type="button" className="btn g sm" onClick={() => set("sessions", [...f.sessions, { startsAt: f.sessions.at(-1)?.startsAt ?? f.starts_at, rounds: "" }])}><Icon name="plus" size={18} />Agregar jornada</button>
              <span className="hint">El check-in de cada jornada abre 30 minutos antes.</span>
            </div>
          )}
        </section>

        <section className="col" style={{ gap: 12 }}>
          <span className="lbl">Mazo y restricciones</span>
          <InfoLabel k="mazo" text="Regla de mazo" {...il} />
          <Seg label="Regla de mazo" value={f.deck_policy} onChange={(v) => !locked && set("deck_policy", v)} options={[["libre", "Libre"], ["por_ronda", "Por ronda"], ["fijo", "Fijo"]]} />
          {f.deck_policy === "libre" && rules.length > 0 && <span className="hint"><Icon name="info" size={15} />Con restricciones, el mazo libre sube a “por ronda” para poder revisarlo.</span>}
          <InfoLabel k="restricciones" text="Restricciones" {...il} />
          <div className="grid3">
            <div className="fld"><label htmlFor="sets">Sets hasta</label><input id="sets" className="inp" value={f.restrictions.upToSetName ?? ""} onChange={(e) => setR({ upToSetName: e.target.value || undefined })} placeholder="Sin límite" disabled={locked} /></div>
            <div className="fld"><label htmlFor="ex">Pokémon ex</label>
              <select id="ex" className="inp" disabled={locked} value={f.restrictions.ex?.kind ?? "permitidos"} onChange={(e) => setR({ ex: e.target.value === "permitidos" ? undefined : { kind: e.target.value, count: e.target.value === "maximo" ? 2 : undefined } })}>
                <option value="permitidos">Permitidos</option><option value="sin_mega">Sin Mega ex</option><option value="prohibidos">Prohibidos</option><option value="solo_ex">Solo ex</option><option value="maximo">Máximo por mazo</option>
              </select>
            </div>
            {f.restrictions.ex?.kind === "maximo" && <div className="fld"><label htmlFor="exm">Máximo de ex</label><NumInput id="exm" className="inp" min={1} max={20} value={f.restrictions.ex.count ?? 2} onValue={(n) => setR({ ex: { kind: "maximo", count: n } })} disabled={locked} /></div>}
          </div>
          <div className="fld"><label htmlFor="ban">Cartas prohibidas (separadas por coma)</label><input id="ban" className="inp" disabled={locked} value={(f.restrictions.bannedCards ?? []).join(", ")} onChange={(e) => setR({ bannedCards: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></div>
          <div className="row wrap" style={{ gap: 16 }}>
            {([["onlyDiamondRarity", "Solo rareza de rombos"], ["noPromos", "Sin promos"]] as const).map(([k, l]) => (
              <label key={k} className="check"><input type="checkbox" disabled={locked} checked={!!f.restrictions[k]} onChange={(e) => setR({ [k]: e.target.checked || undefined })} /><span className="cb">{f.restrictions[k] && <Icon name="check" size={16} weight={3} />}</span><span>{l}</span></label>
            ))}
          </div>
          <div className="fld">
            <label htmlFor="arch">Mazos permitidos (opcional, uno por línea)</label>
            <textarea id="arch" className="inp" rows={5} disabled={locked} value={archText} placeholder={"Déjalo vacío para permitir cualquier mazo.\nEj.\nCharizard Entei\nSuicune Baxcalibur"}
              onChange={(e) => { setArchText(e.target.value); const list = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); setR({ allowedArchetypes: list.length ? list : undefined }); }} />
            <span className="xs">{(f.restrictions.allowedArchetypes ?? []).length ? `${f.restrictions.allowedArchetypes!.length} mazos. El jugador elige uno de la lista al declarar.` : "Con lista, el jugador elige su mazo de ella; sin lista, escribe el arquetipo."}</span>
          </div>
          <div className="fld"><label htmlFor="free">Otra regla (la revisa el juez)</label><input id="free" className="inp" disabled={locked} value={f.restrictions.freeText ?? ""} maxLength={140} onChange={(e) => setR({ freeText: e.target.value || undefined })} /></div>
        </section>

        <section className="col" style={{ gap: 12 }}>
          <span className="lbl">Detalles</span>
          <label className="check"><input type="checkbox" checked={f.invite_only} onChange={(e) => set("invite_only", e.target.checked)} /><span className="cb">{f.invite_only && <Icon name="check" size={16} weight={3} />}</span><span>Solo con invitación<span className="xs" style={{ display: "block" }}>No aparece en la lista de torneos. Solo entra quien tenga el código o el QR.</span></span></label>
          {f.pace !== "ventana" && (
            <>
              <label className="check"><input type="checkbox" checked={f.auto_advance} onChange={(e) => set("auto_advance", e.target.checked)} /><span className="cb">{f.auto_advance && <Icon name="check" size={16} weight={3} />}</span><span>Avance automático de rondas<span className="xs" style={{ display: "block" }}>La siguiente ronda sale sola 1 minuto después de que confirma la última mesa, si no hay casos abiertos. Puedes detenerla en cada ronda.</span></span></label>
              <div className="fld"><label htmlFor="ns">Tiempo para llegar a la mesa</label>
                <select id="ns" className="inp" value={f.noshow_minutes ?? ""} onChange={(e) => set("noshow_minutes", e.target.value ? Number(e.target.value) : null)}>
                  {[5, 10, 15, 20, 30].map((n) => <option key={n} value={n}>{n} minutos: después, quien llegó puede reclamar la victoria</option>)}
                  <option value="">Sin límite: las ausencias las decide el juez</option>
                </select></div>
            </>
          )}
          <div className="fld"><label htmlFor="mr">Rango mínimo</label><select id="mr" className="inp" value={f.min_rank} onChange={(e) => set("min_rank", Number(e.target.value))}>{RANK_NAMES.slice(0, 6).map((r, i) => <option key={r} value={i}>{i === 0 ? "Ninguno" : r}</option>)}</select></div>
          <div className="fld"><label htmlFor="nt">Notas para los jugadores</label><textarea id="nt" className="inp" maxLength={1000} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></div>
        </section>

        <section className="col" style={{ gap: 12 }} aria-labelledby="pr-h">
          <span id="pr-h" className="lbl">Premios</span>
          {f.prize_list.length === 0 && <p className="sm">Opcional. Agrega uno por lugar: cartas digitales, Pase Premium, dinero, premios físicos u otros.</p>}
          {f.prize_list.map((p, i) => {
            const upd = (patch: Partial<Prize>) => set("prize_list", f.prize_list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="box n4 col" style={{ gap: 10 }}>
                <div className="row between">
                  <b className="sm" style={{ color: "var(--ink)" }}>Premio {i + 1}</b>
                  <button type="button" className="ib" aria-label={`Quitar premio ${i + 1}`} onClick={() => set("prize_list", f.prize_list.filter((_, j) => j !== i))}><Icon name="trash" size={20} /></button>
                </div>
                <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                  <div className="fld" style={{ flex: "1 1 160px" }}><label htmlFor={`pp${i}`}>Lugar</label>
                    <select id={`pp${i}`} className="inp" value={p.place} onChange={(e) => upd({ place: e.target.value })}>{PRIZE_PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                  <div className="fld" style={{ flex: "1 1 160px" }}><label htmlFor={`pk${i}`}>Tipo</label>
                    <select id={`pk${i}`} className="inp" value={p.kind} onChange={(e) => upd({ kind: e.target.value })}>{PRIZE_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></div>
                </div>
                <div className="fld"><label htmlFor={`pd${i}`}>Qué se lleva</label>
                  <input id={`pd${i}`} className="inp" maxLength={80} value={p.detail} placeholder={PRIZE_KIND[p.kind]?.hint} onChange={(e) => upd({ detail: e.target.value })} /></div>
                <div className="fld"><label htmlFor={`pc${i}`}>Cómo se escoge</label>
                  <select id={`pc${i}`} className="inp" value={p.choice ?? "none"} onChange={(e) => upd({ choice: e.target.value as Prize["choice"] })}>{PRIZE_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                {p.choice === "lista" && (
                  <div className="fld"><label htmlFor={`po${i}`}>Opciones (de 2 a 12, una por línea)</label>
                    <textarea id={`po${i}`} className="inp" rows={4} value={p.optionsText ?? (p.options ?? []).join("\n")} onChange={(e) => upd({ optionsText: e.target.value })} placeholder={"Ej.\nCarta ★★ 1\nCarta ★★ 2"} /></div>
                )}
                {p.choice === "libre" && <span className="xs">El ganador escribe el nombre de la carta que quiere (sin datos de contacto). Asegúrate de poder entregar cualquiera.</span>}
              </div>
            );
          })}
          {f.prize_list.length < 12 && (
            <button type="button" className="btn g" onClick={() => set("prize_list", [...f.prize_list, { place: f.prize_list.length === 0 ? "1" : f.prize_list.length === 1 ? "2" : "top4", kind: "carta", detail: "" }])}>
              <Icon name="plus" size={18} />Agregar premio
            </button>
          )}
          {f.prize_list.some((x) => x.kind === "dinero") && (
            <p className="xs">Si cobras inscripción y das premios en dinero, revisa las reglas de concursos de tu país. Reta no cobra ni entrega premios.</p>
          )}
          {f.prize_list.length > 0 && (
            <div className="fld" style={{ maxWidth: 260 }}><label htmlFor="ph">Plazo de entrega (horas después del torneo)</label>
              <NumInput id="ph" className="inp" min={1} max={336} value={f.prize_hours} onValue={(n) => set("prize_hours", n)} /></div>
          )}
          {f.prize_list.some((x) => x.kind === "carta") && <p className="xs">Por intercambio en Pocket: revisa que puedas intercambiar esas cartas (rareza y recursos de intercambio del juego). Reta no puede verificarlo.</p>}
          <div className="fld"><label htmlFor="pz">Cómo y cuándo se entregan</label><textarea id="pz" className="inp" maxLength={200} value={f.prizes} onChange={(e) => set("prizes", e.target.value)} placeholder="Ej. Por intercambio en el juego dentro de las 48 h siguientes al torneo" /></div>
        </section>
      </div>

      <aside className="col" style={{ gap: 12, position: "sticky", top: 22 }}>
        <div className="box n6 col edge-c" style={{ gap: 8 }}>
          <span className="lbl">Duración estimada</span>
          <span className="px20 cyan" style={{ fontSize: 56, lineHeight: 1 }}>{estimate}</span>
          <span className="sm">{f.pace === "ventana" ? "Peor caso: cada ronda usa todo su plazo. Termina antes si las mesas cierran a tiempo." : "Peor caso: cada ronda agota su reloj."}</span>
        </div>
        <div className="box n4 col" style={{ gap: 6 }}>
          <span className="lbl" style={{ fontSize: 16 }}>Así lo ven los jugadores</span>
          <span className="sm">Mazo {effPolicy === "por_ronda" ? "por ronda" : effPolicy}. {rules.length ? rules.join(". ") + "." : "Sin restricciones."}</span>
        </div>
        {error && <div className="banner err n4" role="alert"><Icon name="warn" size={18} />{error}</div>}
        {id ? (
          <button className="btn p" disabled={pending} onClick={() => submit(false)}>{pending ? "Guardando…" : "Guardar cambios"}</button>
        ) : (
          <>
            <button className="btn p" disabled={pending} onClick={() => submit(true)}>{pending ? "Creando…" : "Crear y abrir inscripción"}</button>
            <button className="btn g" disabled={pending} onClick={() => submit(false)}>Guardar como borrador</button>
          </>
        )}
      </aside>
    </div>
  );
}
