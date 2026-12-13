"use client";
import Link from "@/components/Link";
import { useEffect, useMemo, useState } from "react";
import {
  acceptTime, answerUnplayed, callJudge, claimNoShow, confirmResult, disputeResult, proposeTime, quickMessage, regenPassword, reportDisconnect, reportResult,
  setAvailability, tableCheckin,
} from "@/actions/match";
import { Countdown, CopyButton, useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Decode } from "@/components/Motion";
import { Status } from "@/components/ui";
import { fmtDateTime, fmtTime, relTime } from "@/lib/format";
import { now } from "@/lib/time";

type Props = {
  match: {
    id: string; status: string; side: "a" | "b"; table: number; gamesA: number; gamesB: number; draws: number; reportedBy: string | null; myReg: string | null;
    scheduledAt: string | null; proposedAt: string | null; proposedBy: string | null; aCheckin: string | null; bCheckin: string | null;
  };
  round: { number: number; bestOf: number; stage: string; endsAt: string | null; extension: number };
  pace: string;
  rival: { name: string; pocket: string | null; friendId: string | null; userId: string | null };
  password: string | null;
  events: { id: number; at: string; mine: boolean; kind: string; text: string | null }[];
  availability: { mine: string[]; theirs: string[] };
  openCase: number | null;
  readOnly: boolean;
  confirmMinutes: number;
  /** Desde cuándo quien sí llegó puede reclamar la victoria por ausencia (null = decide el juez). */
  noShowAt: string | null;
  roundActive: boolean;
  /** Cartas prohibidas del torneo: si hay, se puede llamar al juez por ese motivo. */
  banned: string[];
  /** Mesa sin resultado al cierre (ventana): hasta cuándo responder y qué dijo cada quien. */
  answers: { dueAt: string; mine: string | null; rivalAnswered: boolean } | null;
  /** Hora fijada: enlaces para agregarla al calendario y de dónde salió (horario común o base). */
  calendar?: { google: string; ics: string; source: string | null } | null;
};

/** La hora de la partida en grande, con cuenta regresiva y botones de calendario. */
function MatchTime({ at, rival, calendar, compact }: { at: string; rival: string; calendar: Props["calendar"]; compact?: boolean }) {
  const [clock, setClock] = useState(() => now());
  useEffect(() => { const i = setInterval(() => setClock(now()), 30_000); return () => clearInterval(i); }, []);
  const ms = new Date(at).getTime() - clock;
  const tz = "America/Mexico_City";
  const day = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(new Date(at));
  const time = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(new Date(at));
  const left = ms <= 0 ? "Ya es la hora" : ms < 3_600_000 ? `Empieza en ${Math.ceil(ms / 60_000)} min` : ms < 86_400_000 ? `Empieza en ${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min` : `Empieza en ${Math.round(ms / 86_400_000)} ${Math.round(ms / 86_400_000) === 1 ? "día" : "días"}`;
  if (compact) {
    return <span className="hint" role="status"><Icon name="cal" size={15} />Tu partida: {day}, {time}. {left}.</span>;
  }
  return (
    <div className="chk n6" style={{ padding: 12 }}>
      <div className="panel n4 col" style={{ gap: 4 }}>
        <span className="lbl" style={{ fontSize: 16 }}>Tu partida contra {rival}</span>
        <b style={{ fontSize: 20, color: "var(--ink)" }}>{day.charAt(0).toUpperCase() + day.slice(1)}</b>
        <span className="mono lime" style={{ fontSize: 56, fontWeight: 700, lineHeight: 1 }}>{time}</span>
        <span className="sm">Hora del centro de México · <b style={{ color: "var(--ink)" }}>{left}</b></span>
        {calendar?.source && <span className="xs">{calendar.source === "comun" ? "Los dos marcaron esta hora." : "Es la hora base del torneo: no coincidieron en otra."}</span>}
        {calendar && (
          <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
            <a className="btn s sm" href={calendar.google} target="_blank" rel="noopener noreferrer"><Icon name="cal" size={18} />Google Calendar</a>
            <a className="btn s sm" href={calendar.ics} download="partida.ics"><Icon name="cal" size={18} />iPhone u Outlook</a>
          </div>
        )}
      </div>
    </div>
  );
}

const ANSWER: Record<string, string> = { gane: "Gané", perdi: "Perdí", no_jugamos: "No jugamos" };

/** Mesa sin resultado: Gané / Perdí / No jugamos antes de la hora límite. */
function UnplayedAnswer({ matchId, a, rival, top }: { matchId: string; a: NonNullable<Props["answers"]>; rival: string; top: boolean }) {
  const { run, pending } = useAction();
  const time = new Date(a.dueAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: "America/Mexico_City" });
  const [clock, setClock] = useState(() => now());
  useEffect(() => { const i = setInterval(() => setClock(now()), 15_000); return () => clearInterval(i); }, []);
  const open = clock < new Date(a.dueAt).getTime();
  return (
    <div className="box n4 col edge-e" style={{ gap: 10 }} role="group" aria-label="Qué pasó en tu mesa">
      <b className="warn"><Icon name="warn" size={18} /> Tu mesa quedó sin resultado</b>
      {a.mine ? (
        <span className="sm">Respondiste <b style={{ color: "var(--ink)" }}>{ANSWER[a.mine]}</b>. {a.rivalAnswered ? "Tu rival también respondió: se resuelve en un momento." : `Si ${rival} no responde antes de las ${time}, cuenta lo que dijiste.`}</span>
      ) : open ? (
        <>
          <span className="sm">Di qué pasó antes de las {time}. Si los dos dicen lo mismo, ese es el resultado. Si nadie responde, {top ? "pasa el mejor sembrado" : "es empate"}.{a.rivalAnswered ? ` ${rival} ya respondió.` : ""}</span>
          <div className="grid3" style={{ gap: 8 }}>
            {(["gane", "perdi", "no_jugamos"] as const).map((k) => (
              <button key={k} className={`btn ${k === "gane" ? "p" : "s"} sm`} disabled={pending}
                onClick={() => window.confirm(`¿Confirmas "${ANSWER[k]}"? No se puede cambiar.`) && run(() => answerUnplayed(matchId, k), { ok: "Respuesta enviada." })}>{ANSWER[k]}</button>
            ))}
          </div>
        </>
      ) : <span className="sm">Ya pasó la hora para responder: la mesa se resuelve en un momento.</span>}
    </div>
  );
}

/** Reclamar victoria por ausencia: aparece al llegar y se activa cuando se cumple el tiempo del torneo. */
function NoShowClaim({ at, rival, matchId }: { at: string; rival: string; matchId: string }) {
  const [clock, setClock] = useState(() => now());
  useEffect(() => { const i = setInterval(() => setClock(now()), 10_000); return () => clearInterval(i); }, []);
  const { run, pending } = useAction();
  const ready = clock >= new Date(at).getTime();
  const time = new Date(at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  if (!ready) return <span className="hint" role="status"><Icon name="clock" size={15} />Si {rival} no llega, a las {time} podrás reclamar la victoria por ausencia.</span>;
  return (
    <button className="btn w" disabled={pending}
      onClick={() => window.confirm(`¿${rival} no llegó? Te quedas con la victoria y sale del torneo.`) && run(() => claimNoShow(matchId), { ok: "Victoria por ausencia registrada." })}>
      <Icon name="flag" size={20} />Reclamar victoria por ausencia
    </button>
  );
}

const QUICK = [
  ["buscando", "Ya estoy buscando partida"],
  ["no_conecta", "No conecta: regenero la contraseña"],
  ["dame_2", "Dame 2 minutos"],
  ["se_cayo", "Se cayó mi conexión, vuelvo a buscar"],
  ["listo", "Listo para el siguiente juego"],
  ["gg", "Buena partida"],
] as const;

type Sheet = null | "msg" | "drop" | "judge";

export function MesaClient(p: Props) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [reporting, setReporting] = useState(false);
  const { run, pending } = useAction();
  const m = p.match;
  const myCheckin = m.side === "a" ? m.aCheckin : m.bCheckin;
  const rivalCheckin = m.side === "a" ? m.bCheckin : m.aCheckin;
  const iReported = m.reportedBy !== null && m.reportedBy === m.myReg;
  const rivalReported = m.reportedBy !== null && m.reportedBy !== m.myReg;
  const mine = m.side === "a" ? m.gamesA : m.gamesB;
  const theirs = m.side === "a" ? m.gamesB : m.gamesA;
  const coordinating = p.pace === "ventana" && ["pending", "scheduled"].includes(m.status) && !myCheckin;
  const fid = p.rival.friendId?.replace(/(\d{4})(?=\d)/g, "$1 ");

  return (
    <>
      <div className="box n4 col" style={{ gap: 8 }}>
        <div className="row between sm">
          <span>Nombre en Pocket</span>
          <span className="row" style={{ gap: 6, color: "var(--ink)" }}><b>{p.rival.pocket ?? "—"}</b>{p.rival.pocket && <CopyButton text={p.rival.pocket} label="Copiar" className="btn s sm" />}</span>
        </div>
        <div className="row between sm">
          <span>ID de amigo</span>
          <span className="row" style={{ gap: 6, color: "var(--ink)" }}><b className="mono nw" style={{ fontSize: 14 }}>{fid ?? "—"}</b>{p.rival.friendId && <CopyButton text={p.rival.friendId} label="Copiar" className="btn s sm" />}</span>
        </div>
      </div>

      {coordinating ? (
        <Coordinate {...p} />
      ) : (
        <>
          {p.password && (
            <div className="chk n6" style={{ padding: 12 }}>
              <div className="panel n4 col" style={{ gap: 6 }}>
                <span className="lbl" style={{ fontSize: 16 }}>Contraseña de partida</span>
                <div className="row between">
                  <Decode text={p.password} onceKey={m.id} className="mono lime" style={{ fontSize: 30, fontWeight: 700, letterSpacing: ".04em" }} />
                  <CopyButton text={p.password} label="Copiar" className="btn p sm" />
                </div>
                <span className="xs">En Pocket: Batalla, Partida privada. Escribe la contraseña tal cual, en mayúsculas.</span>
                {!p.readOnly && ["pending", "scheduled", "playing"].includes(m.status) && (
                  <button className="link" disabled={pending} onClick={() => run(() => regenPassword(m.id), { ok: "Contraseña nueva. Tu rival ya la tiene." })}>Generar otra contraseña</button>
                )}
              </div>
            </div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <div className={`box n4 grow row sm ${myCheckin ? "ok" : ""}`} style={{ padding: 10, fontWeight: 700 }}>
              <Icon name={myCheckin ? "check" : "clock"} size={16} weight={2.5} />{myCheckin ? "Tú en mesa" : "Tú: pendiente"}
            </div>
            <div className={`box n4 grow row sm ${rivalCheckin ? "ok" : ""}`} style={{ padding: 10, fontWeight: 700 }}>
              <Icon name={rivalCheckin ? "check" : "clock"} size={16} weight={2.5} />{rivalCheckin ? `${p.rival.name} en mesa` : "Rival: pendiente"}
            </div>
          </div>
          {m.scheduledAt && ["pending", "scheduled"].includes(m.status) && <MatchTime at={m.scheduledAt} rival={p.rival.name} calendar={p.calendar} compact />}
          {!p.readOnly && p.noShowAt && p.roundActive && myCheckin && !rivalCheckin && ["pending", "scheduled", "playing"].includes(m.status) && (
            <NoShowClaim at={p.noShowAt} rival={p.rival.name} matchId={m.id} />
          )}
          {!p.readOnly && !myCheckin && ["pending", "scheduled", "playing"].includes(m.status) && (
            <button className="btn p" disabled={pending} onClick={() => run(() => tableCheckin(m.id), { ok: "Listo: tu rival ya sabe que estás en la mesa." })}>Estoy en la mesa</button>
          )}
        </>
      )}

      {!p.readOnly && !coordinating && m.status !== "disputed" && (
        <div className="grid3" style={{ gap: 8 }}>
          <button className="btn s sm" style={{ width: "100%" }} onClick={() => setSheet("msg")}><Icon name="msg" size={18} />Mensajes</button>
          <button className="btn s sm" style={{ width: "100%" }} onClick={() => setSheet("drop")}><Icon name="wifioff" size={18} />Se cayó</button>
          <button className="btn s sm" style={{ width: "100%" }} onClick={() => setSheet("judge")}><Icon name="judge" size={18} />Juez</button>
        </div>
      )}

      {m.status === "disputed" && p.answers && !p.readOnly && <UnplayedAnswer matchId={m.id} a={p.answers} rival={p.rival.name} top={p.round.stage === "top"} />}
      {m.status === "disputed" && !(p.answers && !p.readOnly) && (
        <Link href={p.openCase ? `/caso/${p.openCase}` : "#"} className="box n4 row edge-e" style={{ color: "inherit", textDecoration: "none" }}>
          <Icon name="flag" />
          <span className="grow col" style={{ gap: 0 }}><b className="err">Disputa abierta</b><span className="xs">El juez revisa el caso{p.openCase ? ` #${p.openCase}` : ""}. Toca para responder.</span></span>
          <Icon name="right" size={20} />
        </Link>
      )}

      {!p.readOnly && rivalReported && m.status === "reported" && (
        <div className="chk n6" style={{ padding: 12 }}>
          <div className="panel n4 col" style={{ alignItems: "center", textAlign: "center", gap: 8 }}>
            <span className="sm">{p.rival.name} reportó</span>
            <span className="mono" style={{ fontSize: 56, fontWeight: 700, lineHeight: 1 }}>{mine}-{theirs}</span>
            <b>{mine > theirs ? "Ganaste" : mine < theirs ? `Ganó ${p.rival.name}` : "Empate"}</b>
            <span className="xs row" style={{ gap: 4 }}><Icon name="clock" size={14} />Se confirma solo en {p.confirmMinutes} min si no respondes.</span>
            <button className="btn p" disabled={pending} onClick={() => run(() => confirmResult(m.id), { ok: "Resultado confirmado." })}>Confirmar</button>
            <button className="btn d" disabled={pending} onClick={() => run(() => disputeResult(m.id), { ok: "Abrimos un caso. El juez lo revisa." })}>No es correcto</button>
          </div>
        </div>
      )}

      {!p.readOnly && iReported && m.status === "reported" && (
        <div className="box n4 col" style={{ gap: 4 }}>
          <Status tone="warn" icon="clock">Esperando que {p.rival.name} confirme {mine}-{theirs}</Status>
          <span className="xs">Si no responde en {p.confirmMinutes} min, se confirma solo.</span>
        </div>
      )}

      {!p.readOnly && ["pending", "scheduled", "playing"].includes(m.status) && !coordinating && (
        reporting ? (
          <Report bestOf={p.round.bestOf} stage={p.round.stage} onCancel={() => setReporting(false)} onSend={(a, b, d) =>
            run(() => reportResult(m.id, a, b, d), { ok: "Reporte enviado. Tu rival tiene que confirmarlo.", then: () => setReporting(false) })} pending={pending} />
        ) : (
          <button className="btn p" onClick={() => setReporting(true)}>Reportar resultado</button>
        )
      )}

      {p.events.length > 0 && (
        <details className="box n4">
          <summary className="lbl" style={{ cursor: "pointer" }}>Registro de la mesa</summary>
          <ul className="col" style={{ listStyle: "none", padding: 0, margin: "10px 0 0", gap: 6 }}>
            {p.events.map((e) => (
              <li key={e.id} className="row sm" style={{ alignItems: "flex-start" }}>
                <span className="mono" style={{ width: 44, flex: "none" }}>{fmtTime(e.at)}</span>
                <span style={{ color: "var(--ink)" }}>{e.mine ? "Tú" : e.kind.includes("autom") || e.kind.includes("plazo") ? "Reta" : p.rival.name}: {e.text ?? EVENT[e.kind] ?? e.kind}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {sheet && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setSheet(null); }}>
          <div className="sheet fade-in" role="dialog" aria-modal="true" aria-label="Opciones de la mesa">
            <div className="grab" />
            {sheet === "msg" && (
              <>
                <b className="t2">Mensaje para {p.rival.name}</b>
                <div className="list">
                  {QUICK.map(([code, text]) => (
                    <button key={code} className="li n4" disabled={pending} onClick={() => run(() => quickMessage(m.id, code), { ok: "Mensaje enviado.", then: () => setSheet(null) })}>
                      <Icon name="msg" size={20} /><span className="grow">{text}</span>
                    </button>
                  ))}
                </div>
                <span className="xs">Puedes enviar otro en 10 segundos. No hay chat libre.</span>
              </>
            )}
            {sheet === "drop" && <DropSheet onDone={() => setSheet(null)} matchId={m.id} rival={p.rival.name} />}
            {sheet === "judge" && (
              <>
                <b className="t2">Llamar al juez</b>
                <div className="list">
                  {([["ausente", "Mi rival no se presenta", "clock"], ...(p.banned.length ? [["carta_prohibida", "Mi rival usó una carta prohibida", "ban"] as const] : []), ["conducta", "Problema de conducta", "flag"], ["juez", "Otra cosa", "judge"]] as const).map(([k, l, ic]) => (
                    <button key={k} className="li n4" disabled={pending} onClick={() => run(() => callJudge(m.id, k), { ok: "Avisamos al juez. Te responde en el caso.", then: (id) => { setSheet(null); if (id) window.location.assign(`/caso/${id}`); } })}>
                      <Icon name={ic} size={20} /><span className="grow">{l}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <button className="btn s" onClick={() => setSheet(null)}>Cerrar</button>
          </div>
        </div>
      )}
    </>
  );
}

const EVENT: Record<string, string> = {
  checkin: "está en la mesa", reporte: "reportó el resultado", "confirmó": "confirmó el resultado", disputa: "disputó el resultado",
  "contraseña": "generó una contraseña nueva", desconexion: "reportó una desconexión", juez: "llamó al juez", disponibilidad: "marcó su disponibilidad",
  propuesta: "propuso una hora", acordada: "aceptó la hora", "confirmación automática": "confirmó el resultado automáticamente", "plazo vencido": "aplicó el plazo vencido",
};

function Report({ bestOf, stage, onSend, onCancel, pending }: { bestOf: number; stage: string; onSend: (a: number, b: number, d: number) => void; onCancel: () => void; pending: boolean }) {
  const opts: [number, number, number, string][] = bestOf === 1
    ? [[1, 0, 0, "Gané"], [0, 1, 0, "Perdí"]]
    : [[2, 0, 0, "Gané"], [2, 1, 0, "Gané"], [1, 2, 0, "Perdí"], [0, 2, 0, "Perdí"]];
  const draws: [number, number, number, string][] = stage === "swiss" ? (bestOf === 1 ? [[0, 0, 1, "Empate"]] : [[1, 1, 0, "Empate por tiempo"], [1, 0, 1, "Gané 1-0 + empate"], [0, 1, 1, "Perdí 0-1 + empate"]]) : [];
  const [pick, setPick] = useState<number | null>(null);
  const [showDraws, setShowDraws] = useState(false);
  const all = [...opts, ...draws];
  return (
    <div className="box n4 col" style={{ gap: 10 }}>
      <b className="t2">¿Cómo quedó?</b>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
        {opts.map((o, i) => (
          <button key={i} className="box card n4 col" aria-pressed={pick === i} onClick={() => setPick(i)}
            style={{ border: 0, cursor: "pointer", alignItems: "center", gap: 2, background: pick === i ? "var(--lime)" : undefined, color: pick === i ? "var(--bg)" : "var(--ink)" }}>
            <span className="mono" style={{ fontSize: 30, fontWeight: 700 }}>{o[0]}-{o[1]}</span>
            <span style={{ fontWeight: 700 }}>{o[3]}</span>
          </button>
        ))}
      </div>
      {draws.length > 0 && !showDraws && <button className="link" onClick={() => setShowDraws(true)}>Hubo un juego empatado</button>}
      {showDraws && draws.map((o, j) => {
        const i = opts.length + j;
        return <button key={i} className={`chip ${pick === i ? "on" : "o"}`} aria-pressed={pick === i} onClick={() => setPick(i)}>{o[3]}</button>;
      })}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn s" onClick={onCancel}>Cancelar</button>
        <button className="btn p" disabled={pick === null || pending} onClick={() => { const o = all[pick!]!; onSend(o[0], o[1], o[2]); }}>
          {pick === null ? "Elige el marcador" : `Enviar ${all[pick]![0]}-${all[pick]![1]}`}
        </button>
      </div>
    </div>
  );
}

function DropSheet({ matchId, rival, onDone }: { matchId: string; rival: string; onDone: () => void }) {
  const [who, setWho] = useState<"yo" | "rival">("yo");
  const [returned, setReturned] = useState(true);
  const { run, pending } = useAction();
  return (
    <>
      <b className="t2">¿Quién se desconectó?</b>
      <div className="seg">
        <button type="button" aria-pressed={who === "yo"} onClick={() => setWho("yo")}>Yo</button>
        <button type="button" aria-pressed={who === "rival"} onClick={() => setWho("rival")}>{rival}</button>
      </div>
      <label className="check">
        <input type="checkbox" checked={returned} onChange={(e) => setReturned(e.target.checked)} />
        <span className="cb">{returned && <Icon name="check" size={16} weight={3} />}</span>
        <span>Ya volvió a buscar partida (dentro de 5 minutos)</span>
      </label>
      <ul className="xs col" style={{ margin: 0, paddingLeft: 18, gap: 4 }}>
        <li>La primera vez, la partida se repite con contraseña nueva.</li>
        <li>Si se cae otra vez o no vuelve en 5 minutos, la partida es para quien se quedó y el juez revisa.</li>
      </ul>
      <button className="btn p" disabled={pending} onClick={() => run(() => reportDisconnect(matchId, who, returned), {
        then: (r) => { onDone(); if (r === "juez") window.location.reload(); },
        ok: returned ? "Contraseña nueva: repitan la partida." : "Avisamos al juez.",
      })}>Avisar a mi rival</button>
    </>
  );
}

/** Ritmo por ventana: disponibilidad en bloques de una hora y propuesta de horario. */
function Coordinate(p: Props) {
  const m = p.match;
  const { run, pending } = useAction();
  const deadline = p.round.endsAt ? new Date(p.round.endsAt).getTime() + p.round.extension * 3_600_000 : now() + 24 * 3_600_000;
  const slots = useMemo(() => {
    const out: Date[] = [];
    const start = new Date(); start.setMinutes(0, 0, 0); start.setHours(start.getHours() + 1);
    for (let t = start.getTime(); t + 3_600_000 <= deadline && out.length < 48; t += 3_600_000) out.push(new Date(t));
    return out;
  }, [deadline]);
  const [mine, setMine] = useState<Set<string>>(() => new Set(p.availability.mine.map((s) => new Date(s).toISOString())));
  const theirs = new Set(p.availability.theirs.map((s) => new Date(s).toISOString()));
  const common = slots.find((s) => mine.has(s.toISOString()) && theirs.has(s.toISOString()) && s.toISOString() !== (m.scheduledAt && new Date(m.scheduledAt).toISOString()));
  const byDay = new Map<string, Date[]>();
  for (const s of slots) {
    const k = s.toDateString();
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }
  const proposalMine = m.proposedAt && m.proposedBy === m.myReg;
  const proposalTheirs = m.proposedAt && m.proposedBy !== m.myReg;
  const picker = (
    <>
      <div className="row between">
        <span className="lbl">Tu disponibilidad</span>
        <span className="xs row" style={{ gap: 10 }}><span className="row" style={{ gap: 4 }}><i style={{ width: 12, height: 12, background: "var(--lime)", display: "inline-block" }} />Tú</span><span className="row" style={{ gap: 4 }}><i style={{ width: 12, height: 12, boxShadow: "inset 0 0 0 2px var(--cyan)", display: "inline-block" }} />{p.rival.name}</span></span>
      </div>
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day} className="col" style={{ gap: 6 }}>
          <span className="xs">{new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "short" }).format(list[0]!)}</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 6 }}>
            {list.map((s) => {
              const k = s.toISOString();
              const on = mine.has(k);
              return (
                <button key={k} type="button" aria-pressed={on} disabled={p.readOnly}
                  onClick={() => setMine((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; })}
                  style={{ minHeight: 40, border: 0, cursor: "pointer", fontWeight: 700, background: on ? "var(--lime)" : "var(--surface)", color: on ? "var(--bg)" : "var(--ink)", boxShadow: theirs.has(k) ? "inset 0 0 0 2px var(--cyan)" : undefined }}>
                  {fmtTime(s)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!p.readOnly && (
        <>
          <button className="btn s" disabled={pending} onClick={() => run(() => setAvailability(m.id, [...mine]), { ok: "Disponibilidad guardada." })}>Guardar disponibilidad</button>
          {!m.scheduledAt && <button className="btn g" disabled={pending} onClick={() => run(() => tableCheckin(m.id), { ok: "Avisamos a tu rival que estás listo." })}>
            <Icon name="zap" size={18} />Jugar ahora{p.rival.name ? ` · avisar a ${p.rival.name}` : ""}
          </button>}
          {m.scheduledAt ? <span className="xs">Marca horas y, si coinciden con las de {p.rival.name}, te sale el botón para proponer. La hora cambia solo si tu rival acepta.</span>
            : <span className="xs">Marcar disponibilidad o proponer cuenta como estar activo si el rival no responde antes del cierre ({relTime(new Date(deadline).toISOString()) === "ahora" ? "ya" : fmtDateTime(new Date(deadline))}).</span>}
          <Countdown to={new Date(deadline).toISOString()} className="sr-only" />
        </>
      )}
    </>
  );
  return (
    <div className="col" style={{ gap: 12 }}>
      {m.scheduledAt && <MatchTime at={m.scheduledAt} rival={p.rival.name} calendar={p.calendar} />}
      {m.scheduledAt && !p.readOnly && (
        <button className="btn p" disabled={pending} onClick={() => run(() => tableCheckin(m.id), { ok: "Listo: tu rival ya sabe que estás en la mesa." })}>
          <Icon name="check" size={20} />Estoy en la mesa
        </button>
      )}
      {m.scheduledAt && <span className="xs">Tócalo a la hora (cuenta desde 30 minutos antes); ahí aparece la contraseña de la partida.{p.noShowAt ? ` Si ${p.rival.name} no llega en ${Math.round((new Date(p.noShowAt).getTime() - new Date(m.scheduledAt).getTime()) / 60_000)} minutos, puedes reclamar la victoria.` : ""}</span>}
      {proposalTheirs ? (
        <div className="box n4 col edge-l" style={{ gap: 8 }}>
          <b>{p.rival.name} propone {fmtDateTime(m.proposedAt!)}</b>
          {!p.readOnly && <button className="btn p" disabled={pending} onClick={() => run(() => acceptTime(m.id), { ok: "¡Agendada!" })}>Aceptar</button>}
        </div>
      ) : proposalMine ? (
        <div className="box n4"><Status tone="warn" icon="clock">Propusiste {fmtDateTime(m.proposedAt!)}. Esperando respuesta.</Status></div>
      ) : common ? (
        <div className="box n4 row edge-l" style={{ justifyContent: "space-between" }}>
          <span><b>{fmtDateTime(common)}</b><br /><span className="xs">Primer bloque en común</span></span>
          {!p.readOnly && <button className="btn p sm" disabled={pending} onClick={() => run(() => proposeTime(m.id, common.toISOString()), { ok: "Propuesta enviada." })}>Proponer</button>}
        </div>
      ) : null}
      {m.scheduledAt ? (
        <details className="box n4">
          <summary className="sm" style={{ cursor: "pointer", fontWeight: 700, color: "var(--ink)" }}>¿No puedes a esa hora? Propón otra</summary>
          <div className="col" style={{ gap: 12, marginTop: 12 }}>{picker}</div>
        </details>
      ) : picker}
    </div>
  );
}
