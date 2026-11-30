import Link from "@/components/Link";
import { ActionButton, CopyButton, LiveRefresh } from "@/components/client";
import { Icon } from "@/components/Icon";
import { Empty, Status } from "@/components/ui";
import { prizeStep } from "@/actions/prizes";
import { fmtDateTime, ordinal } from "@/lib/format";
import { awardLabel, awardState, deadline, type Award } from "@/lib/prizes";
import { PrizePhotos } from "@/components/Prizes";
import { signPrizeImages } from "@/lib/prize-images";
import { requireTournamentStaff } from "@/lib/staff";
import { supabaseServer } from "@/lib/supabase/server";
import { now } from "@/lib/time";
import { ChooseFor, OptionsForm } from "./Forms";

export const metadata = { title: "Entrega de premios" };

type Row = Award & { username: string; pocket_name: string | null; friend_id: string | null; is_guest: boolean; chosen_by_winner: boolean };

export default async function PremiosStaff({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, t } = await requireTournamentStaff(id);
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("staff_prize_awards", { p_tournament: id });
  const rows = (data ?? []) as Row[];
  const urls = await signPrizeImages(supabase, rows.map((a) => ({ place: "", kind: "", detail: "", images: a.images ?? [] })), true);
  const done = rows.filter((a) => a.received_at || a.delivered_at).length;
  return (
    <>
      <LiveRefresh channel={`premios-${id}`} watch={[{ table: "prize_awards", filter: `tournament_id=eq.${id}` }]} />
      <h1 className="t1">Entrega de premios</h1>
      <span className="sm">{t.name} · plazo de {t.prize_hours} h · {done} de {rows.length} entregados</span>
      {!rows.length && (
        <Empty icon="gift" title={t.status === "finished" ? "Este torneo no tiene premios por entregar" : "Los premios aparecen al terminar el torneo"}>
          {t.status === "finished" ? "No había premios configurados cuando terminó." : "Se crea una entrega por cada ganador, con su nombre en Pocket y su ID de amigo."}
        </Empty>
      )}
      <div className="col" style={{ gap: 12, maxWidth: 640 }}>
        {rows.map((a) => {
          const st = awardState(a);
          const due = deadline(a, t.prize_hours);
          const canChooseFor = a.choice_mode !== "none" && !a.chosen_at && (a.is_guest || now() >= new Date(a.created_at).getTime() + 24 * 3_600_000);
          return (
            <section key={a.id} className="box n4 col" style={{ gap: 10 }}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <span className="lbl" style={{ fontSize: 16 }}>{ordinal(a.placement)} lugar · {a.username}</span>
                <Status tone={st.tone} icon={st.icon}>{st.label}</Status>
              </div>
              <b style={{ fontSize: 18 }}>{awardLabel(a)}</b>
              <PrizePhotos paths={a.images} urls={urls} label={awardLabel(a)} />
              {a.chosen_at && <span className="xs">{a.chosen_by_winner ? "Lo eligió el ganador" : "Lo eligió el staff"} · {fmtDateTime(a.chosen_at)}</span>}
              {a.is_guest ? (
                <span className="sm">Invitado sin cuenta: entrégalo en persona o pídele sus datos de Pocket.</span>
              ) : (
                <dl className="reg-dl" style={{ marginTop: 0 }}>
                  <dt>Nombre en Pocket</dt><dd>{a.pocket_name ?? "Sin capturar"}</dd>
                  <dt>ID de amigo</dt><dd className="mono">{a.friend_id ?? "Sin capturar"}</dd>
                </dl>
              )}
              {a.friend_id && <CopyButton text={a.friend_id} label="Copiar ID de amigo" className="btn g sm" />}
              {!a.delivered_at && <span className="sm"><Icon name="clock" size={15} /> Entregar antes del {fmtDateTime(due.toISOString())}</span>}
              {a.choice_mode !== "none" && !a.chosen_at && !a.is_guest && !canChooseFor && <span className="sm">El ganador tiene hasta el {fmtDateTime(new Date(new Date(a.created_at).getTime() + 24 * 3_600_000).toISOString())} para elegir.</span>}
              {!a.chosen_at && !a.delivered_at && (a.choice_mode === "none" || a.choice_mode === "lista") && <OptionsForm award={a.id} current={a.options} images={a.images ?? []} imageUrls={urls} userId={me.id} />}
              {canChooseFor && <ChooseFor award={a.id} mode={a.choice_mode} options={a.options} />}
              {!a.delivered_at && (
                <div className="reg-actions">
                  {a.kind === "carta" && !a.sent_at && !a.is_guest && <ActionButton className="btn c" action={prizeStep} args={[a.id, "enviado"]} ok="Le avisamos al ganador.">Solicitud enviada</ActionButton>}
                  {a.kind !== "carta" && !a.sent_at && !a.is_guest && <ActionButton className="btn c" action={prizeStep} args={[a.id, "contactado"]} ok="Le avisamos al ganador.">Ya contacté al ganador</ActionButton>}
                  <ActionButton className="btn p" action={prizeStep} args={[a.id, "entregado"]} ok="Marcado como entregado." disabled={a.choice_mode !== "none" && !a.chosen_at}
                    confirm={`¿Marcar como entregado: ${awardLabel(a)}? Se le pide al ganador que lo confirme.`}>Premio entregado</ActionButton>
                </div>
              )}
              {a.case_id && <Link href={`/staff/torneo/${id}/casos/${a.case_id}`} className="btn d sm"><Icon name="flag" size={18} />Caso #{a.case_id}</Link>}
            </section>
          );
        })}
      </div>
      <p className="xs">Dinero y premios físicos se entregan fuera de la app: Reta no cobra, no paga ni guarda datos bancarios. Aquí solo queda el registro de la entrega.</p>
    </>
  );
}
