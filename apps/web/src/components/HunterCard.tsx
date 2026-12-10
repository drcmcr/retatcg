import type { CSSProperties, ReactNode } from "react";
import { Identicon } from "@/components/Identicon";
import { rankFoil } from "@/lib/foil-palette";
import { Medal } from "@/components/Medal";
import { MedalArt } from "@/components/MedalArt";
import { Vitrina } from "@/components/Vitrina";
import { Prog } from "@/components/ui";
import { RANK_FINISH, rankFromPR, type MedalCode } from "@/lib/game";
import { fmtNum } from "@/lib/format";
import type { MedalTitle, UserMedal } from "@/lib/medal-types";

export type CardMedal = Pick<UserMedal, "name" | "tier" | "spec" | "edition" | "total">;
export type CardData = {
  userId: string;
  username: string;
  pr: number;
  season?: number;
  leaderboardPosition?: number;
  /** Título armado con una medalla ("Campeón · Copa Pioneros") o uno de antes. */
  title?: MedalTitle | null;
  /** Vitrina: hasta 3 medallas. */
  showcase?: CardMedal[];
};

/** Tarjeta de cazador: acabado por rango, PR, progreso, título y la vitrina de medallas. */
export function HunterCard({ d, showMedals = true }: { d: CardData; showMedals?: boolean }) {
  const r = rankFromPR(d.pr, d.leaderboardPosition);
  const vit = (d.showcase ?? []).slice(0, 3);
  return (
    <div className="hcard n6 foil-on" style={{ background: RANK_FINISH[r.name], ...rankFoil(r.name), "--fxd": "-1.2s" } as CSSProperties}>
      <span className="fx fx-f" aria-hidden="true"><span className="fx-flow" /></span>
      <span className="fx fx-s" aria-hidden="true"><span className="fx-shine" /></span>
      <div className="hcard-in n6">
        <div className="row between">
          <span className="lbl" style={{ fontSize: 16 }}>Tarjeta de cazador</span>
          <span className="lbl" style={{ fontSize: 16 }}>T{d.season ?? 1}</span>
        </div>
        <HunterSummary d={d} />
        {showMedals && vit.length > 0 && <Vitrina medals={vit} />}
      </div>
    </div>
  );
}

/**
 * Cuerpo de la tarjeta: ícono, nombre, título, rango, PR y avance. `compact` pone el título bajo el nombre
 * (tarjeta del perfil); `pr` permite pasar el PR ya armado (por ejemplo, con números que ruedan).
 */
export function HunterSummary({ d, compact, pr }: { d: CardData; compact?: boolean; pr?: ReactNode }) {
  const r = rankFromPR(d.pr, d.leaderboardPosition);
  const next = r.toNext === null ? "Leyenda de la temporada" : r.name === "Maestro Cazador" && r.division === "I" ? `${r.toNext} PR para Leyenda` : `${r.progress} / 100 PR para la siguiente división`;
  const title = d.title && (
    <div className="row" style={{ gap: compact ? 6 : 7 }}>
      {d.title.spec ? <MedalArt spec={d.title.spec} size={compact ? 16 : 20} /> : d.title.legacy ? <Medal code={d.title.legacy as MedalCode} size={compact ? 18 : 22} /> : null}
      <span className="px lime" style={{ fontSize: compact ? 18 : 20, lineHeight: 1 }}>{d.title.text}</span>
    </div>
  );
  return (
    <>
      {compact ? (
        <div className="row" style={{ gap: 10 }}>
          <Identicon seed={d.userId} size={40} />
          <div className="col" style={{ gap: 5, minWidth: 0 }}>
            <b style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>{d.username}</b>
            {title}
          </div>
        </div>
      ) : (
        <>
          <div className="row" style={{ gap: 10 }}>
            <Identicon seed={d.userId} size={34} />
            <b style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>{d.username}</b>
          </div>
          {title}
        </>
      )}
      <div className="row between" style={{ alignItems: "baseline" }}>
        <span className="rank">{r.name} {r.division}</span>
        <span className="mono lime nw" style={{ fontWeight: 700 }}>{pr ?? fmtNum(d.pr)} PR</span>
      </div>
      <Prog filled={Math.round((r.progress / 100) * 20)} />
      <span className="xs">{next}</span>
    </>
  );
}
