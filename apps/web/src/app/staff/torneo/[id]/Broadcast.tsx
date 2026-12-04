"use client";
import { broadcastTournament } from "@/actions/broadcast";
import { useAction } from "@/components/client";
import { Icon } from "@/components/Icon";
import { fmtDateTime } from "@/lib/format";

export type BroadcastInfo = { notify: number; email: number; sent_at: string | null; sent_notified: number | null; sent_emailed: number | null };

/** Avisar a todos los usuarios de Reta que el torneo está abierto (solo superadmin, una vez). */
export function Broadcast({ id, info }: { id: string; info: BroadcastInfo }) {
  const { run, pending } = useAction();
  if (info.sent_at) {
    return (
      <div className="box n4 col" style={{ gap: 6 }}>
        <span className="lbl">Avisar a todos</span>
        <span className="row" style={{ gap: 8 }}><Icon name="check" size={18} className="lime" /><b style={{ color: "var(--ink)" }}>Enviado el {fmtDateTime(info.sent_at)}</b></span>
        <span className="sm">{info.sent_notified} avisos en la app y {info.sent_emailed} correos. Solo se puede mandar una vez por torneo.</span>
      </div>
    );
  }
  return (
    <div className="box n4 col" style={{ gap: 8, boxShadow: "inset 3px 0 0 var(--lime)" }}>
      <span className="lbl">Avisar a todos</span>
      <span className="sm">Manda a todas las cuentas de Reta que no están en este torneo un aviso al teléfono y un correo con la info y los premios.</span>
      <span className="row" style={{ gap: 14 }}>
        <span className="row" style={{ gap: 6 }}><Icon name="bell" size={16} /><b className="mono" style={{ color: "var(--ink)" }}>{info.notify}</b><span className="xs">avisos</span></span>
        <span className="row" style={{ gap: 6 }}><Icon name="msg" size={16} /><b className="mono" style={{ color: "var(--ink)" }}>{info.email}</b><span className="xs">correos</span></span>
      </span>
      <span className="xs">Los correos respetan a quien se dio de baja. Solo se puede mandar una vez: hazlo cuando el torneo ya esté listo.</span>
      <button className="btn p" disabled={pending || info.notify === 0}
        onClick={() => {
          if (!window.confirm(`¿Mandar el aviso a ${info.notify} personas (${info.email} por correo)? No se puede deshacer.`)) return;
          void run(() => broadcastTournament(id), { ok: "Listo. El aviso va en camino." });
        }}>
        <Icon name="megaphone" size={20} />{pending ? "Enviando…" : `Avisar a ${info.notify} personas`}
      </button>
    </div>
  );
}
