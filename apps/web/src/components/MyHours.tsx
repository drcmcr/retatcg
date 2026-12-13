"use client";
import { useMemo, useState } from "react";
import { setTournamentAvailability } from "@/actions/player";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import type { HourDay } from "@/lib/hours";

/**
 * Disponibilidad del torneo: el jugador marca una vez en qué horas puede jugar.
 * Con eso el emparejamiento prefiere rivales con horario en común y cada mesa sale con hora.
 */
export function MyHours({ tournamentId, days, initial, playAt, running }: {
  tournamentId: string; days: HourDay[]; initial: number[]; playAt: string; running: boolean;
}) {
  const { run, pending } = useAction();
  const [mine, setMine] = useState<Set<number>>(() => new Set(initial));
  const [saved, setSaved] = useState<Set<number>>(() => new Set(initial));
  const [editing, setEditing] = useState(initial.length === 0);
  const [day, setDay] = useState(days[0]?.key ?? "");
  const current = days.find((d) => d.key === day) ?? days[0];
  const dirty = useMemo(() => mine.size !== saved.size || [...mine].some((x) => !saved.has(x)), [mine, saved]);
  const daysMarked = days.filter((d) => d.slots.some((s) => saved.has(s.at))).length;
  if (!days.length) return null;

  const toggle = (at: number) => setMine((prev) => { const n = new Set(prev); if (n.has(at)) n.delete(at); else n.add(at); return n; });
  const copyToAll = () => {
    if (!current) return;
    const hours = new Set(current.slots.filter((s) => mine.has(s.at)).map((s) => s.hour));
    setMine((prev) => {
      const n = new Set([...prev].filter((at) => !days.some((d) => d.slots.some((s) => s.at === at))));
      for (const d of days) for (const s of d.slots) if (hours.has(s.hour)) n.add(s.at);
      return n;
    });
  };
  const save = () => run(() => setTournamentAvailability(tournamentId, [...mine].map((x) => new Date(x).toISOString())), {
    ok: mine.size ? "Horarios guardados." : "Quitaste tus horarios: jugarás a la hora base.",
    then: () => { setSaved(new Set(mine)); setEditing(false); },
  });

  if (!editing) {
    return (
      <div className="box n4 row edge-l" style={{ gap: 10 }}>
        <Icon name="cal" size={22} />
        <span className="grow col" style={{ gap: 0 }}>
          <b style={{ color: "var(--ink)" }}>Tus horarios: {saved.size} {saved.size === 1 ? "hora" : "horas"} en {daysMarked} {daysMarked === 1 ? "día" : "días"}</b>
          <span className="xs">Si no coincides con tu rival, juegan a las {playAt}.</span>
        </span>
        <button className="btn s sm" onClick={() => setEditing(true)}>Cambiar</button>
      </div>
    );
  }

  return (
    <section className="box n4 col" style={{ gap: 12 }} aria-labelledby="mis-horas">
      <div className="col" style={{ gap: 4 }}>
        <b id="mis-horas" className="t2">¿A qué horas puedes jugar?</b>
        <span className="sm">
          {running ? "Cuenta para las rondas que faltan. " : ""}Te emparejamos con quien comparte tus horarios y tu partida sale a la primera hora que los dos marquen. Si no coinciden, juegan a las <b style={{ color: "var(--ink)" }}>{playAt}</b> (hora del centro de México).
        </span>
      </div>
      <div className="row" style={{ gap: 6, overflowX: "auto", paddingBottom: 2 }} role="tablist" aria-label="Día">
        {days.map((d) => {
          const n = d.slots.filter((s) => mine.has(s.at)).length;
          return (
            <button key={d.key} role="tab" aria-selected={d.key === current?.key} className={`chip ${d.key === current?.key ? "on" : "o"}`} style={{ flex: "none" }} onClick={() => setDay(d.key)}>
              {d.label}{n ? ` · ${n}` : ""}
            </button>
          );
        })}
      </div>
      {current && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 6 }} role="group" aria-label={`Horas del ${current.label}`}>
          {current.slots.map((s) => {
            const on = mine.has(s.at);
            return (
              <button key={s.at} type="button" aria-pressed={on} onClick={() => toggle(s.at)}
                style={{ minHeight: 44, border: 0, cursor: "pointer", fontWeight: 700, fontVariantNumeric: "tabular-nums", background: on ? "var(--lime)" : "var(--surface)", color: on ? "var(--bg)" : "var(--ink)", boxShadow: on ? undefined : "inset 0 0 0 1px var(--line)" }}>
                {String(s.hour).padStart(2, "0")}:00
              </button>
            );
          })}
        </div>
      )}
      {days.length > 1 && <button className="link sm" style={{ padding: 0, alignSelf: "flex-start" }} onClick={copyToAll}>Usar estas horas en todos los días</button>}
      <div className="row" style={{ gap: 8 }}>
        {saved.size > 0 && <button className="btn s" disabled={pending} onClick={() => { setMine(new Set(saved)); setEditing(false); }}>Cancelar</button>}
        <button className="btn p grow" disabled={pending || (!dirty && saved.size > 0)} onClick={save}>
          {mine.size ? `Guardar ${mine.size} ${mine.size === 1 ? "hora" : "horas"}` : "Guardar sin horarios"}
        </button>
      </div>
    </section>
  );
}
