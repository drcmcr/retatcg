"use client";
import Link from "next/link";
import { useState } from "react";
import { dropTournament, register, unregister } from "@/actions/player";
import { ActionButton, useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Status } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { now } from "@/lib/time";

type Props = {
  t: { id: string; code: string; name: string; status: string; starts_at: string; checkin_minutes: number; pace: string; policy: string; rules: string[]; format: string; category: string; inviteOnly?: boolean };
  me: { id: string } | null;
  reg: { status: string; checked_in_at?: string | null } | null;
  matchId?: string;
  deck?: { round: number; archetype: string; status: string; img: string | null } | null;
};

const DECK_ST: Record<string, { tone: "ok" | "warn" | "err" | "cyan"; icon: "check" | "clock" | "warn"; label: string }> = {
  unreviewed: { tone: "cyan", icon: "clock", label: "Por revisar" },
  approved: { tone: "ok", icon: "check", label: "Aprobado" },
  infraction: { tone: "err", icon: "warn", label: "Con infracción: corrígelo" },
};

/** Mi mazo declarado: captura, arquetipo y estado de revisión. */
function MyDeck({ deck, href, canChange }: { deck: NonNullable<Props["deck"]>; href: string; canChange: boolean }) {
  const st = DECK_ST[deck.status] ?? DECK_ST.unreviewed!;
  return (
    <details className="reg n4">
      <summary>
        <span className="grow" style={{ minWidth: 0 }}>
          <span className="lbl" style={{ fontSize: 14 }}>Tu mazo{deck.round > 0 ? ` · ronda ${deck.round}` : ""}</span>
          <span className="ttl">{deck.archetype}</span>
          <span className="row reg-st"><Status tone={st.tone} icon={st.icon}>{st.label}</Status></span>
        </span>
        <span className="xs" style={{ color: "var(--ink-2)" }}>Ver</span>
        <span className="reg-chev" aria-hidden="true"><Icon name="right" size={20} /></span>
      </summary>
      <div className="reg-body col">
        {deck.img && (
          <a href={deck.img} target="_blank" rel="noopener noreferrer" aria-label="Ver la captura de tu mazo en grande" style={{ marginTop: 10 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- captura privada con enlace firmado */}
            <img src={deck.img} alt={`Captura de tu mazo: ${deck.archetype}`} style={{ width: "100%", maxHeight: "40vh", objectFit: "contain", background: "var(--bg)", display: "block" }} />
          </a>
        )}
        {canChange && <Link href={href} className="btn g sm"><Icon name="edit" size={18} />Cambiar mazo</Link>}
      </div>
    </details>
  );
}

export function EnrollActions({ t, me, reg, matchId, deck }: Props) {
  const [sheet, setSheet] = useState(false);
  const [accept, setAccept] = useState(false);
  const { run, pending } = useAction();
  const checkinOpen = now() >= new Date(t.starts_at).getTime() - t.checkin_minutes * 60_000;
  const active = reg && ["registered", "checked_in", "waitlist"].includes(reg.status);
  const needsCheckin = !!reg && t.pace !== "ventana" && (reg.status === "registered" || (reg.status === "waitlist" && !reg.checked_in_at));

  if (!me) {
    if (t.status !== "registration") return null;
    return (
      <div className="box card n4 col edge-l">
        <b>¿Quieres jugar?</b>
        <span className="sm">Crea tu cuenta con tu correo en un minuto.</span>
        <Link href={`/entrar?siguiente=/torneo/${t.code}`} className="btn p">Entrar para inscribirme</Link>
      </div>
    );
  }

  if (t.status === "finished") return reg ? <Link href={`/resultado/${t.id}`} className="btn p">Ver mi resultado</Link> : null;
  if (t.status === "cancelled") return null;

  if (t.status === "running") {
    if (!reg || !["checked_in"].includes(reg.status)) return null;
    return (
      <>
        {matchId && <Link href={`/mesa/${matchId}`} className="btn p"><Icon name="play" size={20} />Ir a mi mesa</Link>}
        {deck && <MyDeck deck={deck} href={`/torneo/${t.code}/mazo`} canChange={false} />}
        {t.policy === "por_ronda" && <Link href={`/torneo/${t.code}/mazo`} className="btn c"><Icon name="ticket" size={20} />Declarar mazo para la siguiente ronda</Link>}
        <ActionButton className="btn d sm" action={() => dropTournament(t.id)} confirm="¿Retirarte del torneo? Ya no te emparejarán, no puedes volver y cada ronda suiza que falte cuenta como derrota para tu PR." ok="Te retiraste del torneo.">Retirarme del torneo</ActionButton>
      </>
    );
  }

  if (t.status !== "registration") return null;

  if (active) {
    return (
      <>
        <div className="row between box n4">
          {reg!.status === "checked_in" ? <Status tone="ok" icon="check">Check-in listo</Status>
            : reg!.status === "waitlist" ? <Status tone="warn" icon="clock">{reg!.checked_in_at ? "En espera · presente" : "En lista de espera"}</Status>
            : <Status tone="ok" icon="check">Estás inscrito</Status>}
        </div>
        {reg!.status === "waitlist" && t.pace !== "ventana" && (
          <span className="xs">Si alguien no hace check-in, su lugar pasa al primero en espera que sí lo hizo.</span>
        )}
        {needsCheckin && checkinOpen && <Link href={`/torneo/${t.code}/checkin`} className="btn p"><Icon name="check" size={20} />Hacer check-in</Link>}
        {t.policy !== "libre" && (deck
          ? <MyDeck deck={deck} href={`/torneo/${t.code}/mazo`} canChange />
          : <Link href={`/torneo/${t.code}/mazo`} className="btn w"><Icon name="warn" size={20} />Declarar mazo (obligatorio)</Link>)}
        {needsCheckin && !checkinOpen && (
          <span className="xs" style={{ textAlign: "center" }}>El check-in abre {t.checkin_minutes} min antes: {fmtDateTime(new Date(new Date(t.starts_at).getTime() - t.checkin_minutes * 60_000))}. Si no lo haces, cuenta como falta.</span>
        )}
        <ActionButton className="btn d" action={() => unregister(t.id)} confirm="¿Liberar tu lugar? Si te das de baja antes de que empiece, no cuenta como falta." ok="Liberaste tu lugar. Gracias por avisar.">Ya no puedo ir</ActionButton>
      </>
    );
  }

  return (
    <>
      {t.inviteOnly && <span className="xs" style={{ textAlign: "center" }}>Torneo con invitación. Si te invitaron, abre el enlace personal que te mandaron. Sin enlace entras a la lista de espera: si sobran lugares al cerrar el check-in, juegas.</span>}
      <button className={t.inviteOnly ? "btn s" : "btn p"} onClick={() => setSheet(true)}>{t.inviteOnly ? "Entrar a la lista de espera" : "Inscribirme"}</button>
      {sheet && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
          <div className="sheet fade-in" role="dialog" aria-modal="true" aria-labelledby="ins-title">
            <div className="grab" />
            <b id="ins-title" className="t2">{t.inviteOnly ? "Lista de espera" : "Confirma tu inscripción"}</b>
            <div className="col" style={{ gap: 4 }}>
              {[["Torneo", t.name], ["Fecha", fmtDateTime(t.starts_at)], ["Formato", t.format], ["Da PR", t.category]].map(([k, v]) => (
                <div key={k} className="row between sm"><span>{k}</span><b style={{ color: "var(--ink)", textAlign: "right" }}>{v}</b></div>
              ))}
            </div>
            <div className="box card n4 col" style={{ gap: 6 }}>
              <span className="lbl" style={{ fontSize: 16 }}>Reglas de mazo</span>
              <span className="sm">
                {t.policy === "libre" ? "Mazo libre: puedes cambiarlo en cada encuentro." : t.policy === "por_ronda" ? "Mazo por ronda: lo declaras antes de cada emparejamiento." : "Mazo fijo: lo declaras al inscribirte y no cambia."}
                {t.rules.length ? ` ${t.rules.join(". ")}.` : ""}
              </span>
            </div>
            <label className="check">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
              <span className="cb">{accept && <Icon name="check" size={16} weight={3} />}</span>
              <span>Acepto las reglas del torneo y de mazo.</span>
            </label>
            <button className="btn p" disabled={!accept || pending} onClick={() => run(() => register(t.id), {
              then: (st) => { setSheet(false); if (t.policy === "fijo") window.location.assign(`/torneo/${t.code}/mazo`); void st; },
              ok: t.inviteOnly ? "Estás en la lista de espera." : "¡Listo! Estás inscrito.",
            })}>{pending ? "Guardando…" : t.inviteOnly ? "Entrar a la lista de espera" : "Confirmar inscripción"}</button>
            <button className="btn s" onClick={() => setSheet(false)}>Ahora no</button>
          </div>
        </div>
      )}
    </>
  );
}
