"use client";
import Link from "@/components/Link";
import { useState } from "react";
import { HunterCard, type CardData } from "@/components/HunterCard";
import { MedalArt, medalLabel } from "@/components/MedalArt";
import { Burst, CountUp } from "@/components/Motion";
import { CATEGORY } from "@/lib/game";
import { editionText, tierText, type UserMedal } from "@/lib/medal-types";
import { fmtNum } from "@/lib/format";

type Props = {
  tournament: { name: string; code: string; top: number; category: string };
  result: { placement: number; wins: number; losses: number; draws: number; prDelta: number; players: number; medal: UserMedal | null };
  breakdown: { wins?: number; losses?: number; draws?: number; unplayed?: number; rondasSinJugar?: number; placementBonus?: number; multiplier?: number; eligible?: boolean; reason?: string };
  pr: { before: number; now: number };
  rank: { beforeName: string; nowName: string; up: boolean };
  card: CardData;
};

export function ResultSteps(p: Props) {
  const hasThird = p.rank.up || !!p.result.medal;
  const total = hasThird ? 3 : 2;
  const [step, setStep] = useState(1);
  const r = p.result;
  return (
    <div className="chk" style={{ minHeight: "100dvh", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="steps" aria-label={`Tarjeta ${step} de ${total}`}>{Array.from({ length: total }, (_, i) => <i key={i} className={i < step ? "on" : ""} />)}</div>
      {step === 1 && (
        <div className="panel n6 col fade-in" style={{ flex: 1, alignItems: "center", justifyContent: "center", textAlign: "center", gap: 8 }}>
          <span className="lbl">{p.tournament.name}</span>
          {/* El lugar cae "en pixeles" desde la primera pintura (CSS: no espera a JavaScript). */}
          <span className="px20 lime m-stamp" style={{ fontSize: 120, lineHeight: 0.85, position: "relative" }}>
            {r.placement <= 3 && <Burst onceKey={`lugar-${p.tournament.code}`} count={r.placement === 1 ? 22 : 12} spread={r.placement === 1 ? 170 : 110} />}
            {r.placement}<span style={{ fontFamily: "var(--f-ui)", fontSize: ".42em", fontWeight: 800, verticalAlign: ".95em" }}>.º</span>
          </span>
          <b className="t2 m-rise" style={{ "--i": 5 } as React.CSSProperties}>{r.placement === 1 ? "¡Campeón!" : p.tournament.top && r.placement <= p.tournament.top ? `Top ${p.tournament.top}` : `De ${r.players} jugadores`}</b>
          <span className="mono m-rise" style={{ fontSize: 22, "--i": 6 } as React.CSSProperties}>{r.wins}-{r.losses}-{r.draws}</span>
        </div>
      )}
      {step === 2 && (
        <div className="panel n6 col fade-in" style={{ flex: 1, justifyContent: "center", gap: 10 }}>
          <span className="lbl">Tus PR</span>
          <div className="row between" style={{ alignItems: "baseline" }}>
            <span className="mono muted">{fmtNum(p.pr.before)} →</span>
            <CountUp from={p.pr.before} to={p.pr.now} ms={900} format={fmtNum} onceKey={`pr-${p.tournament.code}`} className="mono lime" style={{ fontSize: 40, fontWeight: 700 }} />
          </div>
          {p.breakdown.eligible ? (
            <div className="col sm" style={{ gap: 4 }}>
              <Line l={`Victorias × ${r.wins}`} v={p.breakdown.wins ?? 0} />
              <Line l={`Derrotas × ${r.losses}`} v={p.breakdown.losses ?? 0} />
              {r.draws > 0 && <Line l={`Empates × ${r.draws}`} v={p.breakdown.draws ?? 0} />}
              {(p.breakdown.unplayed ?? 0) < 0 && <Line l={`Rondas sin jugar × ${p.breakdown.rondasSinJugar ?? 0} (dejaste el torneo)`} v={p.breakdown.unplayed!} />}
              {(p.breakdown.placementBonus ?? 0) > 0 && <Line l="Bono por lugar" v={p.breakdown.placementBonus!} />}
              <div className="sep" />
              <Line l={`${CATEGORY[p.tournament.category]?.label} ×${p.breakdown.multiplier}`} v={r.prDelta} strong />
            </div>
          ) : (
            <span className="sm">Este torneo no dio PR: {p.breakdown.reason ?? "no cumple los requisitos"}.</span>
          )}
        </div>
      )}
      {step === 3 && (
        <div className="panel n6 col fade-in" style={{ flex: 1, justifyContent: "center", gap: 12, textAlign: "center" }}>
          <span className="px20 lime m-stamp" style={{ fontSize: 40, lineHeight: 1 }}>{r.medal ? `¡Medalla ${tierText(r.medal).toLowerCase()}!` : "¡A la caza!"}</span>
          {r.medal && (
            <div className="col m-rise" style={{ alignItems: "center", gap: 6, "--i": 2 } as React.CSSProperties}>
              <MedalArt spec={r.medal.spec} size={128} label={medalLabel(r.medal)} />
              <b style={{ fontSize: 18 }}>{r.medal.name}</b>
              <span className="xs">{[tierText(r.medal), editionText(r.medal)].filter(Boolean).join(" · ")}</span>
            </div>
          )}
          {p.rank.up && <span className="sm">Subiste a {p.rank.nowName}</span>}
          <div className="m-rise" style={{ textAlign: "left", "--i": 3 } as React.CSSProperties}><HunterCard d={p.card} /></div>
        </div>
      )}
      {step < total ? (
        <button className="btn p" onClick={() => setStep(step + 1)}>{step === 1 ? "Ver mis PR" : "Ver lo nuevo"}</button>
      ) : (
        <>
          <Link href="/perfil/compartir" className="btn p">Compartir mi tarjeta</Link>
          {r.medal && <Link href={`/medalla/${r.medal.id}`} className="btn s">{r.medal.tier === "participante" ? "Ver mi medalla" : "Ver medalla y usar título"}</Link>}
          <Link href={`/torneo/${p.tournament.code}?pestana=tabla`} className="btn g">Ver la tabla final</Link>
        </>
      )}
    </div>
  );
}

function Line({ l, v, strong }: { l: string; v: number; strong?: boolean }) {
  return <div className="row between m-rise" style={{ "--i": strong ? 6 : 2 } as React.CSSProperties}><span className="mono" style={strong ? { color: "var(--lime)" } : undefined}>{l}</span><b className="mono" style={{ color: strong ? "var(--lime)" : "var(--ink)" }}>{v >= 0 ? "+" : ""}{v}</b></div>;
}
