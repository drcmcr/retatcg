"use client";
// Ventana que aparece una vez al terminar un torneo (o al ganar una insignia) con todo lo que ganaste.
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BADGE_INFO, type BadgeCode } from "@reta/torneo";
import { markRewardsSeen } from "@/actions/rewards";
import { Badge } from "@/components/Badge";
import { EventTicket, type EventBadge } from "@/components/EventTicket";
import { Icon } from "@/components/Icon";
import { Medal } from "@/components/Medal";
import { Burst } from "@/components/Motion";
import { MEDAL_INFO, type MedalCode } from "@/lib/game";

export type Rewards = {
  result: {
    tournament_id: string; name: string; code: string; placement: number; players: number; pr_delta: number;
    wins: number; losses: number; draws: number; new_medals: string[]; prize: boolean;
  } | null;
  badges: { badge: BadgeCode; tournament_id: string | null }[];
  events?: (EventBadge & { tournament_id: string })[];
};

export function RewardsWindow({ data }: { data: Rewards }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const r = data.result;
  // En la pantalla de resultado ya se ve todo: ahí no se abre.
  const hidden = !open || path.startsWith("/resultado") || path.startsWith("/mesa");

  useEffect(() => {
    if (hidden) return;
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function close(then?: string) {
    setOpen(false);
    start(async () => {
      await markRewardsSeen().catch(() => null);
      if (then) router.push(then); else router.refresh();
    });
  }
  if (hidden) return null;

  const medals = (r?.new_medals ?? []) as MedalCode[];
  const events = data.events ?? [];
  const title = r ? (r.placement === 1 ? "¡Campeón!" : "¡Torneo terminado!") : events.length ? "¡Insignia exclusiva!" : data.badges.length > 1 ? "¡Insignias nuevas!" : "¡Insignia nueva!";
  const nothingNew = !medals.length && !data.badges.length && !events.length && !r?.prize;

  return (
    <div className="sheet-back mid" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} tabIndex={-1} className="panel n6 col rewards fade-in" role="dialog" aria-modal="true" aria-labelledby="rec-titulo">
        <button className="ib rewards-x" aria-label="Cerrar" disabled={pending} onClick={() => close()}><Icon name="x" /></button>
        {r && <span className="lbl" style={{ textAlign: "center", padding: "0 40px" }}>{r.name}</span>}
        {r && (
          <span className="px20 lime m-stamp" style={{ fontSize: 76, lineHeight: 0.85, textAlign: "center", position: "relative" }} aria-label={`Lugar ${r.placement} de ${r.players}`}>
            {(r.placement <= 3 || !nothingNew) && <Burst onceKey={`recompensa-${r.tournament_id}`} count={r.placement === 1 ? 22 : 14} spread={150} />}
            {r.placement}<span style={{ fontFamily: "var(--f-ui)", fontSize: ".42em", fontWeight: 800, verticalAlign: ".95em" }}>.º</span>
          </span>
        )}
        {!r && <span style={{ position: "relative", alignSelf: "center" }}><Burst onceKey={`insignia-${data.badges.map((b) => b.badge).join("-")}`} count={14} spread={130} /></span>}
        <b id="rec-titulo" className="t2" style={{ textAlign: "center" }}>{title}</b>
        {r && (
          <span className="row" style={{ justifyContent: "center", gap: 14 }}>
            <span className="mono" style={{ fontSize: 18 }}>{r.wins}-{r.losses}-{r.draws}</span>
            <span className="sm">de {r.players} jugadores</span>
            <b className={`mono ${r.pr_delta > 0 ? "lime" : ""}`} style={{ fontSize: 18 }}>{r.pr_delta >= 0 ? "+" : ""}{r.pr_delta} PR</b>
          </span>
        )}
        {events.map((e) => (
          <div key={e.tournament_id} className="col m-rise" style={{ gap: 4, "--i": 2 } as React.CSSProperties}>
            <span className="xs" style={{ textAlign: "center", color: "var(--lime)" }}>Insignia exclusiva · solo la tienen quienes terminaron</span>
            <EventTicket b={e} />
          </div>
        ))}
        {!nothingNew && (medals.length > 0 || data.badges.length > 0 || r?.prize) && (
          <ul className="plain col" style={{ gap: 8 }} aria-label="Lo que ganaste">
            {medals.map((m, i) => (
              <li key={m} className="box card n4 row m-rise rw-item" style={{ "--i": i + 2 } as React.CSSProperties}>
                <Medal code={m} size={40} state="new" />
                <span className="col" style={{ gap: 0 }}><b className="px lime" style={{ fontSize: 19 }}>Medalla {MEDAL_INFO[m].name}</b><span className="xs">Desbloqueaste un título nuevo</span></span>
              </li>
            ))}
            {data.badges.map((b, i) => (
              <li key={b.badge} className="box card n4 row m-rise rw-item" style={{ "--i": medals.length + i + 2 } as React.CSSProperties}>
                <Badge code={b.badge} size={40} />
                <span className="col" style={{ gap: 0 }}><b className="px lime" style={{ fontSize: 19 }}>Insignia {BADGE_INFO[b.badge].name}</b><span className="xs">{b.badge === "pionero" ? "Por jugar en los primeros días de Reta" : "Por traer amigos que ya juegan"}</span></span>
              </li>
            ))}
            {r?.prize && (
              <li className="box card n4 row m-rise rw-item" style={{ "--i": medals.length + data.badges.length + 2 } as React.CSSProperties}>
                <span className="lp-ico n4" style={{ width: 40, height: 40 }} aria-hidden="true"><Icon name="gift" size={20} /></span>
                <span className="col" style={{ gap: 0 }}><b className="px lime" style={{ fontSize: 19 }}>Ganaste premio</b><span className="xs">Elígelo y sigue su entrega</span></span>
              </li>
            )}
          </ul>
        )}
        {nothingNew && r && <span className="sm" style={{ textAlign: "center" }}>Esta vez no hubo medallas nuevas. Sigue jugando: cada torneo cuenta para tu temporada.</span>}
        <div className="col" style={{ gap: 8 }}>
          {r?.prize && <button className="btn p" disabled={pending} onClick={() => close("/premios")}><Icon name="gift" size={20} />Elegir mi premio</button>}
          {r && <button className={r.prize ? "btn s" : "btn p"} disabled={pending} onClick={() => close(`/resultado/${r.tournament_id}`)}>Ver mi resultado</button>}
          {!r && <button className="btn p" disabled={pending} onClick={() => close(events.length ? "/perfil" : "/invitar")}>Ver mis insignias</button>}
        </div>
      </div>
    </div>
  );
}
