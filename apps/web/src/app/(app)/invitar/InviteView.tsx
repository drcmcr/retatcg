import { BADGE_INFO, BADGES, CLOSED_BADGES, PRIORITY_MIN_ACTIVE, nextRecruiterTier } from "@reta/torneo";
import { Badge } from "@/components/Badge";
import { Icon } from "@/components/Icon";
import { Prog, Status, TopBar } from "@/components/ui";
import { CAMPAIGN } from "@/lib/campaign";
import { ClaimForm, ShareInvite } from "./InviteClient";

export type Mine = {
  code: string; active: number; badges: string[]; invited_by: string | null; can_claim: boolean;
  friends: { username: string; joined: string; active: boolean }[];
};

/** Pantalla "Invita amigos" (sin datos: los recibe ya cargados). */
export function InviteView({ m, url, top, me, campaign, pending }: { m: Mine; url: string; top: { username: string; active: number }[]; me: string; campaign: boolean; pending: string | null }) {
  const next = nextRecruiterTier(m.active);
  const priority = m.active >= PRIORITY_MIN_ACTIVE;
  const pendingFriends = m.friends.filter((f) => !f.active).length;

  return (
    <main className="screen">
      <TopBar title="Invita amigos" back="/perfil" />

      <section className="box n4 col" style={{ gap: 12 }}>
        <span className="lbl">Tu código</span>
        <span className="invite-code" aria-label={`Tu código: ${m.code.split("").join(" ")}`}>{m.code}</span>
        <span className="xs mono" style={{ wordBreak: "break-all" }}>{url}</span>
        <ShareInvite url={url} code={m.code} />
        <span className="sm">Tu amigo crea su cuenta con tu enlace o escribe tu código. <b style={{ color: "var(--ink)" }}>Cuenta como amigo activo cuando termina su primer torneo</b>: registrarse no basta.</span>
      </section>

      <section className="box n4 col" style={{ gap: 8 }} aria-labelledby="progreso">
        <div className="row between">
          <span id="progreso" className="lbl">Amigos activos</span>
          <span className="mono" style={{ fontSize: 22, color: "var(--ink)" }}>{m.active}</span>
        </div>
        {next ? (
          <>
            <Prog filled={m.active} of={next.need} />
            <span className="xs">{next.missing === 1 ? "Te falta 1 amigo activo" : `Te faltan ${next.missing} amigos activos`} para {BADGE_INFO[next.badge].name}.</span>
          </>
        ) : <span className="xs">Tienes todos los niveles de Reclutador.</span>}
        {pendingFriends > 0 && <span className="xs">{pendingFriends === 1 ? "1 amigo ya se registró y le falta" : `${pendingFriends} amigos ya se registraron y les falta`} terminar su primer torneo.</span>}
        {priority
          ? <Status tone="ok" icon="check">Te inscribes antes en torneos con inscripción prioritaria</Status>
          : <span className="hint"><Icon name="clock" size={15} />Con {PRIORITY_MIN_ACTIVE} amigos activos te inscribes antes que los demás en torneos con inscripción prioritaria.</span>}
      </section>

      <section className="col" style={{ gap: 8 }} aria-labelledby="insignias">
        <span id="insignias" className="lbl">Insignias</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
          {BADGES.filter((b) => !CLOSED_BADGES.includes(b) || m.badges.includes(b)).map((b) => {
            const has = m.badges.includes(b);
            return (
              <div key={b} className="box n4 row" style={{ gap: 8, padding: 8, alignItems: "flex-start" }}>
                <Badge code={b} size={40} on={has} />
                <div className="col" style={{ gap: 1 }}>
                  <span className="px" style={{ fontSize: 18, lineHeight: 1, color: has ? "var(--ink)" : "var(--ink-2)" }}>{BADGE_INFO[b].name}</span>
                  <span className="xs" style={{ fontSize: 12, lineHeight: 1.25 }}>{has ? "Ganada" : BADGE_INFO[b].how}</span>
                </div>
              </div>
            );
          })}
        </div>
        <span className="xs">Las insignias son permanentes y aparecen en tu perfil. No cuentan para la Final de Temporada.</span>
      </section>

      {campaign && (
        <section className="box n4 col" style={{ gap: 10, boxShadow: "inset 3px 0 0 var(--lime)" }} aria-labelledby="campana">
          <div className="row" style={{ gap: 8 }}><Icon name="gift" size={20} className="lime" /><span id="campana" className="lbl">{CAMPAIGN.title}</span></div>
          <span className="sm">{CAMPAIGN.prize} La entrega {CAMPAIGN.by}, el organizador; Reta no participa en la entrega.</span>
          {top.length ? (
            <ol className="plain col" style={{ gap: 6 }}>
              {top.map((r, i) => (
                <li key={r.username} className="row between" style={{ gap: 8 }}>
                  <span className="row" style={{ gap: 10 }}>
                    <span className="mono" style={{ width: 22, color: i < 3 ? "var(--lime)" : "var(--ink-2)" }}>{i + 1}</span>
                    <b style={{ color: "var(--ink)" }}>{r.username}{r.username === me ? " (tú)" : ""}</b>
                  </span>
                  <span className="mono">{r.active}</span>
                </li>
              ))}
            </ol>
          ) : <span className="xs">Todavía nadie suma amigos activos este mes. El primero que lo logre encabeza la tabla.</span>}
        </section>
      )}

      <section className="col" style={{ gap: 8 }} aria-labelledby="amigos">
        <span id="amigos" className="lbl">Tus invitados</span>
        {m.friends.length ? (
          <div className="list">
            {m.friends.map((f) => (
              <div key={f.username} className="li n4">
                <span className="avatar n4" style={{ background: "var(--card)" }}><Icon name="user" /></span>
                <span className="grow"><span className="ttl">{f.username}</span></span>
                {f.active ? <Status tone="ok" icon="check">Activo</Status> : <Status tone="muted" icon="clock">Falta su primer torneo</Status>}
              </div>
            ))}
          </div>
        ) : <span className="sm">Aún no se une nadie con tu código. Compártelo en tu grupo de TCG Pocket.</span>}
      </section>

      {m.invited_by && <span className="sm"><Icon name="users" size={15} /> Te invitó {m.invited_by}.</span>}
      {!m.invited_by && m.can_claim && <section className="box n4"><ClaimForm initial={pending} /></section>}
    </main>
  );
}
