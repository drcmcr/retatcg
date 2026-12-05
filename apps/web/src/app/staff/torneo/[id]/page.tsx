import Link from "@/components/Link";
import { ActionButton, Countdown, LiveRefresh } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Stat } from "@/components/ui";
import { cancelTournament, nextRound, publishTournament, roundClock, setRoundHold, staffMatch, startTournament } from "@/actions/staff";
import { CATEGORY, PACE_LABEL, formatLabel, lockedOnPublish, publishConfirm } from "@/lib/game";
import { fmtDateTime } from "@/lib/format";
import { requireTournamentStaff } from "@/lib/staff";
import { loadRegs, loadRounds, regName } from "@/lib/tournament";
import { Announcement } from "./Announcement";
import { ShareBox } from "./ShareBox";
import { Broadcast, type BroadcastInfo } from "./Broadcast";
import { DeleteTournament } from "./DeleteTournament";
import { Invites, type Invite } from "./Invites";
import { supabaseServer } from "@/lib/supabase/server";
import { qrSvg, siteOrigin } from "@/lib/share";
import { now } from "@/lib/time";

export const metadata = { title: "Control del torneo" };

const ST: Record<string, [string, string, "check" | "play" | "clock" | "flag" | "cal"]> = {
  confirmed: ["var(--ok)", "Confirmada", "check"], playing: ["var(--cyan)", "Jugando", "play"], reported: ["var(--warn)", "Por confirmar", "clock"],
  disputed: ["var(--err)", "Disputa", "flag"], pending: ["var(--line)", "Sin empezar", "clock"], scheduled: ["var(--cyan)", "Agendada", "cal"],
};

export default async function Control({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, t } = await requireTournamentStaff(id);
  const [regs, { rounds, matches }] = await Promise.all([loadRegs(t.id), loadRounds(t.id)]);
  const byId = new Map(regs.map((r) => [r.id, r]));
  const round = rounds.find((r) => r.number === t.current_round);
  const current = round ? matches.filter((m) => m.round_id === round.id) : [];
  const pending = current.filter((m) => m.status !== "confirmed").length;
  const checked = regs.filter((r) => r.status === "checked_in").length;
  const registered = regs.filter((r) => ["registered", "checked_in"].includes(r.status)).length;
  const autoOn = t.auto_advance && t.pace.kind !== "ventana";
  // Ronda diaria a hora fija: la siguiente ronda no sale antes del cierre.
  const fixedWait = t.pace.kind === "ventana" && !!t.pace.fixed && !!round?.ends_at && now() < new Date(round.ends_at).getTime();
  const late = round?.ends_at && new Date(round.ends_at).getTime() < now();
  const order = (s: string) => ["disputed", "reported", "pending", "scheduled", "playing", "confirmed"].indexOf(s);
  const sorted = [...current].sort((a, b) => order(a.status) - order(b.status) || a.table_no - b.table_no);
  const shareUrl = `${await siteOrigin()}/torneo/${t.code}`;
  const canShare = ["registration", "running"].includes(t.status);
  const svg = canShare ? await qrSvg(shareUrl) : "";
  const message = t.invite_only
    ? `${t.name}${t.club ? ` (${t.club})` : ""}, torneo con invitación en Reta. ${fmtDateTime(t.starts_at)}. Entra a la lista de espera aquí: ${shareUrl} · código ${t.code}`
    : `Te invito a ${t.name}${t.club ? ` (${t.club})` : ""}, torneo en Reta. ${fmtDateTime(t.starts_at)}. Inscríbete aquí: ${shareUrl} · código ${t.code}`;
  // Avisar a todos: solo superadmin, con la inscripción abierta y si no es con invitación.
  const canBroadcast = me.isSuperadmin && t.status === "registration" && !t.invite_only;
  const broadcast = canBroadcast ? ((await (await supabaseServer()).rpc("broadcast_preview", { p_tournament: t.id })).data as BroadcastInfo | null) : null;
  // Invitaciones personales (torneos con invitación): se preparan desde el borrador.
  const showInvites = t.invite_only && ["draft", "pending_approval", "registration"].includes(t.status);
  const invitesLocked = t.status !== "draft" && t.status !== "pending_approval" && now() >= new Date(t.starts_at).getTime() - t.checkin_minutes * 60_000;
  let invites: Invite[] = [];
  if (showInvites) {
    const supabase = await supabaseServer();
    const { data } = await supabase.from("tournament_invites").select("id,token,label,status,used:profiles!tournament_invites_used_by_fkey(username)")
      .eq("tournament_id", t.id).order("created_at");
    invites = ((data ?? []) as unknown as { id: string; token: string; label: string; status: string; used: { username: string } | null }[])
      .map((i) => ({ id: i.id, token: i.token, label: i.label, status: i.status, used_by_name: i.used?.username ?? null }));
  }
  const invitesBox = showInvites
    ? <Invites tournamentId={t.id} origin={shareUrl.replace(/\/torneo\/.*$/, "")} name={t.name} when={fmtDateTime(t.starts_at)} capacity={t.capacity} seated={registered} invites={invites} locked={invitesLocked} />
    : null;

  return (
    <>
      <LiveRefresh channel={`staff-${t.id}`} watch={[{ table: "matches", filter: `tournament_id=eq.${t.id}` }, { table: "registrations", filter: `tournament_id=eq.${t.id}` }, { table: "tournaments", filter: `id=eq.${t.id}` }, { table: "rounds", filter: `tournament_id=eq.${t.id}` }, { table: "cases", filter: `tournament_id=eq.${t.id}` }]} />
      <div className="row between wrap">
        <div className="col" style={{ gap: 2 }}>
          <h1 className="t1">{t.status === "running" && round ? `Ronda ${round.number}${round.stage === "swiss" && t.format !== "single_elim" ? ` de ${t.swiss_rounds}${t.format === "groups" ? " · grupos" : ""}` : t.format === "groups" ? " · play offs" : " · eliminación"}` : t.name}</h1>
          <span className="sm">{t.name} · {CATEGORY[t.category]?.label} · {formatLabel(t)} · {PACE_LABEL[t.pace.kind]} · código <span className="mono">{t.code}</span></span>
        </div>
        <div className="row wrap">
          {!["draft", "pending_approval"].includes(t.status) && <Link href={`/torneo/${t.code}`} className="btn g sm"><Icon name="trophy" size={18} />Página del torneo</Link>}
          {["draft", "pending_approval", "registration"].includes(t.status) && <Link href={`/staff/torneo/${t.id}/vista-previa`} className="btn g sm"><Icon name="eye" size={18} />Vista previa</Link>}
          {["draft", "pending_approval", "registration"].includes(t.status) && <Link href={`/staff/torneo/${t.id}/editar`} className="btn g sm"><Icon name="edit" size={18} />Editar</Link>}
        </div>
      </div>

      {t.status === "draft" && (
        <div className="box n6 col" style={{ gap: 10, maxWidth: 560 }}>
          <b className="t2">Borrador</b>
          <span className="sm">Nadie lo ve todavía. Revisa la vista previa antes de publicar. Al publicarlo se abre la inscripción{["clasificatorio", "mayor"].includes(t.category) ? " (o se pide aprobación al superadmin)" : ""}.</span>
          <div className="banner warn n4 col" style={{ alignItems: "flex-start", gap: 6 }}>
            <span className="row" style={{ gap: 8 }}><Icon name="warn" size={18} /><b>Al publicar ya no se pueden cambiar:</b></span>
            <ul className="sm" style={{ margin: 0, paddingLeft: 22 }}>{lockedOnPublish(t).map((l) => <li key={l}>{l}</li>)}</ul>
            <span className="xs">Si algo no está bien, cámbialo en Editar antes de publicar. Fecha, cupo, notas y premios sí se pueden editar después.</span>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <Link href={`/staff/torneo/${t.id}/vista-previa`} className="btn s"><Icon name="eye" size={18} />Ver vista previa</Link>
            <ActionButton action={publishTournament} args={[t.id]} ok="Publicado." confirm={publishConfirm(t)}>Publicar torneo</ActionButton>
            <DeleteTournament id={t.id} name={t.name} />
          </div>
        </div>
      )}
      {t.status === "pending_approval" && <div className="banner warn n4"><Icon name="clock" size={18} />Esperando la aprobación del superadmin.</div>}
      {t.status !== "registration" && invitesBox && <div style={{ maxWidth: 560 }}>{invitesBox}</div>}

      {t.status === "registration" && (
        <div className="grid2">
          <div className="col" style={{ gap: 14 }}>
            <div className="grid3">
              <Stat value={registered} label={`Inscritos de ${t.capacity}`} />
              <Stat value={checked} label="Con check-in" tone="ok" />
              <Stat value={regs.filter((r) => r.status === "waitlist").length} label="En espera" />
            </div>
            <div className="box n4 col" style={{ gap: 10 }}>
              <b>Empezar el torneo</b>
              <span className="sm">
                {t.pace.kind === "ventana" ? `Empieza solo el ${fmtDateTime(t.starts_at)}: todos los inscritos juegan. También puedes empezarlo ahora.`
                  : `Juegan quienes hicieron check-in (${checked}). Los demás quedan fuera. Inicio programado: ${fmtDateTime(t.starts_at)}.`}
              </span>
              <ActionButton action={startTournament} args={[t.id]} ok="¡Empezó! Ronda 1 emparejada." confirm={`¿Empezar con ${t.pace.kind === "ventana" ? registered : checked} jugadores?`}
                disabled={(t.pace.kind === "ventana" ? registered : checked) < 2}>Empezar y emparejar ronda 1</ActionButton>
            </div>
            <Link href={`/staff/torneo/${t.id}/inscritos`} className="btn g">Ver inscritos, invitados y jueces</Link>
          </div>
          <div className="col" style={{ gap: 12 }}>
            {invitesBox}
            <ShareBox id={t.id} url={shareUrl} code={t.code} svg={svg} message={message} inviteOnly={t.invite_only} />
            {broadcast && <Broadcast id={t.id} info={broadcast} />}
            <Announcement id={t.id} current={t.announcement} />
            <ActionButton className="btn d" action={cancelTournament} args={[t.id]} confirm="¿Cancelar el torneo? Se avisa a todos los inscritos." ok="Torneo cancelado.">Cancelar torneo</ActionButton>
          </div>
        </div>
      )}

      {t.status === "running" && round && (
        <div className="grid2">
          <div className="col" style={{ gap: 12 }}>
            <div className="tables">
              {sorted.map((m) => {
                const st = m.status === "pending" && late && t.pace.kind !== "ventana" ? (["var(--err)", "Atrasada", "clock"] as const) : ST[m.status]!;
                return (
                  <div key={m.id} className="tcell n4" style={{ boxShadow: `inset 3px 0 0 ${st[0]}` }}>
                    <div className="row between"><b className="mono">Mesa {m.table_no}</b><span className="st" style={{ color: st[0] }}><Icon name={st[2]} size={14} weight={2.5} />{st[1]}</span></div>
                    <span>{regName(byId.get(m.a))}</span>
                    <span className="muted">{m.b ? `vs ${regName(byId.get(m.b))}` : "Bye"}</span>
                    {m.status === "confirmed" && m.b && <span className="mono xs ok">{m.double_loss ? "Derrota doble" : `${m.games_a}-${m.games_b}`}</span>}
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      {m.b && <Link className="link xs" style={{ padding: 0 }} href={`/mesa/${m.id}`}>Ver mesa</Link>}
                      {m.b && <Link className="link xs" style={{ padding: 0 }} href={`/staff/torneo/${t.id}/mesa/${m.id}`}>Poner resultado</Link>}
                    </div>
                    {t.pace.kind === "ventana" && m.status !== "confirmed" && m.b && (
                      <div className="row" style={{ gap: 6 }}>
                        <ActionButton className="btn s sm" action={staffMatch} args={[m.id, "recordar"]} ok="Recordatorio enviado.">Recordar</ActionButton>
                        <ActionButton className="btn s sm" action={staffMatch} args={[m.id, "extender", 12]} ok="Plazo extendido 12 h." disabled={m.extension_hours >= 24}>+12 h</ActionButton>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="col ctrl" style={{ gap: 12, position: "sticky", top: 22 }}>
            {round.ends_at && (
              <div className="box n4 row between">
                <div className="col" style={{ gap: 0 }}>
                  <span className="lbl" style={{ fontSize: 16 }}>{t.pace.kind === "ventana" ? "Cierra" : round.status === "paused" ? "En pausa" : "Tiempo"}</span>
                  {t.pace.kind === "ventana" ? <span className="px20 warn" style={{ fontSize: 30 }}>{fmtDateTime(round.ends_at)}</span>
                    : <Countdown to={round.ends_at} paused={round.status === "paused" ? round.paused_remaining : null} className="px20 warn" style={{ fontSize: 44, lineHeight: 1 }} />}
                </div>
                {t.pace.kind !== "ventana" && (
                  <div className="col" style={{ gap: 6 }}>
                    {round.status === "paused"
                      ? <ActionButton className="btn g sm" action={roundClock} args={[round.id, "reanudar"]}>Reanudar</ActionButton>
                      : <ActionButton className="btn g sm" action={roundClock} args={[round.id, "pausar"]}>Pausar</ActionButton>}
                    <ActionButton className="btn g sm" action={roundClock} args={[round.id, "agregar", 5]} ok="+5 minutos.">+5 min</ActionButton>
                  </div>
                )}
              </div>
            )}
            <div className="row" style={{ gap: 10 }}>
              <Stat value={current.length - pending} label="Confirmadas" tone="ok" />
              <Stat value={current.filter((m) => m.status === "disputed").length} label="En disputa" tone="err" />
            </div>
            <div className="box n4 col" style={{ gap: 8 }}>
              <b>{t.pace.kind === "ventana" ? "Cerrar ronda" : "Siguiente ronda"}</b>
              <span className="sm">{pending ? `Faltan ${pending} mesas. Se activa cuando todas estén confirmadas.` : "Todas las mesas confirmaron."}{t.pace.kind === "ventana" ? " Al vencer el plazo, Reta aplica las reglas y avanza sola." : ""}</span>
              {autoOn && (
                <span className={`hint ${round.auto_hold ? "warn" : ""}`} role="status">
                  <Icon name={round.auto_hold ? "warn" : "zap"} size={15} />
                  {round.auto_hold ? "Avance automático detenido en esta ronda: emparejas tú."
                    : pending ? "Cuando confirmen todas, sale sola 1 minuto después (si no hay casos abiertos)."
                    : "Sale sola en menos de 1 minuto si no hay casos abiertos."}
                </span>
              )}
              {fixedWait && <span className="hint" role="status"><Icon name="cal" size={15} />Ronda diaria a hora fija: la siguiente sale sola el {fmtDateTime(round.ends_at!)}.</span>}
              <ActionButton action={nextRound} args={[t.id, round.number]} disabled={pending > 0 || fixedWait} ok="Listo.">
                {autoOn && !round.auto_hold && !pending ? "Ya: " : ""}{round.stage === "swiss" && round.number >= t.swiss_rounds ? (t.format === "swiss_topcut" ? "Empezar top cut" : t.format === "groups" ? "Empezar play offs" : "Terminar torneo") : current.length === 1 && round.stage === "top" ? "Terminar torneo" : `Emparejar ronda ${round.number + 1}`}
              </ActionButton>
              {autoOn && (
                <ActionButton className="btn g sm" action={setRoundHold} args={[t.id, !round.auto_hold]} ok={round.auto_hold ? "Avance automático reanudado." : "Avance automático detenido."}>
                  {round.auto_hold ? "Reanudar avance automático" : "Detener avance automático"}
                </ActionButton>
              )}
            </div>
            <Announcement id={t.id} current={t.announcement} />
          </div>
        </div>
      )}

      {t.status === "finished" && (
        <div className="col" style={{ gap: 10, maxWidth: 560 }}>
          <div className="banner n4" style={{ background: "var(--surface)" }}><Icon name="trophy" />El torneo terminó. PR, medallas y títulos ya se aplicaron.</div>
          <Link href={`/staff/torneo/${t.id}/premios`} className="btn p"><Icon name="gift" size={20} />Entrega de premios</Link>
          <Link href={`/torneo/${t.code}?pestana=tabla`} className="btn g">Ver la tabla final</Link>
        </div>
      )}
      {t.status === "cancelled" && (
        <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
          <div className="banner err n4 grow"><Icon name="x" size={18} />Torneo cancelado.{t.current_round > 0 ? " Ya tuvo rondas: se queda en el historial." : ""}</div>
          {t.current_round === 0 && <DeleteTournament id={t.id} name={t.name} />}
        </div>
      )}
    </>
  );
}
