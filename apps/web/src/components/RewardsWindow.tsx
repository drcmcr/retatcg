"use client";
// Ventana que aparece una vez al terminar un torneo (o al ganar una medalla) con todo lo que ganaste.
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { markRewardsSeen } from "@/actions/rewards";
import { Icon } from "@/components/Icon";
import { MedalArt, medalLabel } from "@/components/MedalArt";
import { Burst } from "@/components/Motion";
import { editionText, tierText, type UserMedal } from "@/lib/medal-types";

export type Rewards = {
  result: {
    tournament_id: string; name: string; code: string; placement: number; players: number; pr_delta: number;
    wins: number; losses: number; draws: number; prize: boolean;
  } | null;
  medals: UserMedal[];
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

  const medals = data.medals ?? [];
  const title = r ? (r.placement === 1 ? "¡Campeón!" : "¡Torneo terminado!") : medals.length > 1 ? "¡Medallas nuevas!" : "¡Medalla nueva!";
  const nothingNew = !medals.length && !r?.prize;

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
        {!r && <span style={{ position: "relative", alignSelf: "center" }}><Burst onceKey={`medalla-${medals.map((m) => m.id).join("-")}`} count={14} spread={130} /></span>}
        <b id="rec-titulo" className="t2" style={{ textAlign: "center" }}>{title}</b>
        {r && (
          <span className="row" style={{ justifyContent: "center", gap: 14 }}>
            <span className="mono" style={{ fontSize: 18 }}>{r.wins}-{r.losses}-{r.draws}</span>
            <span className="sm">de {r.players} jugadores</span>
            <b className={`mono ${r.pr_delta > 0 ? "lime" : ""}`} style={{ fontSize: 18 }}>{r.pr_delta >= 0 ? "+" : ""}{r.pr_delta} PR</b>
          </span>
        )}
        {medals.map((m, i) => (
          <div key={m.id} className="col m-rise" style={{ alignItems: "center", gap: 4, "--i": i + 2 } as React.CSSProperties}>
            <MedalArt spec={m.spec} size={medals.length > 1 ? 72 : 112} label={medalLabel(m)} />
            <b className="px lime" style={{ fontSize: 20, textAlign: "center" }}>{m.kind === "torneo" ? `Medalla ${tierText(m).toLowerCase()}` : m.name}</b>
            <span className="xs" style={{ textAlign: "center" }}>{m.kind === "torneo" ? [m.name, editionText(m)].filter(Boolean).join(" · ") : m.subtitle}</span>
          </div>
        ))}
        {r?.prize && (
          <div className="box card n4 row m-rise rw-item" style={{ "--i": medals.length + 2 } as React.CSSProperties}>
            <span className="lp-ico n4" style={{ width: 40, height: 40 }} aria-hidden="true"><Icon name="gift" size={20} /></span>
            <span className="col" style={{ gap: 0 }}><b className="px lime" style={{ fontSize: 19 }}>Ganaste premio</b><span className="xs">Elígelo y sigue su entrega</span></span>
          </div>
        )}
        {nothingNew && r && <span className="sm" style={{ textAlign: "center" }}>Sigue jugando: cada torneo que terminas te da su medalla.</span>}
        <div className="col" style={{ gap: 8 }}>
          {r?.prize && <button className="btn p" disabled={pending} onClick={() => close("/premios")}><Icon name="gift" size={20} />Elegir mi premio</button>}
          {r && <button className={r.prize ? "btn s" : "btn p"} disabled={pending} onClick={() => close(`/resultado/${r.tournament_id}`)}>Ver mi resultado</button>}
          {!r && <button className="btn p" disabled={pending} onClick={() => close(medals.length === 1 ? `/medalla/${medals[0]!.id}` : "/perfil/medallas")}>Ver mis medallas</button>}
        </div>
      </div>
    </div>
  );
}
