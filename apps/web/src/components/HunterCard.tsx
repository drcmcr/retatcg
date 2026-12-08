import { Identicon } from "@/components/Identicon";
import { Medal } from "@/components/Medal";
import { MedalArt, medalLabel } from "@/components/MedalArt";
import { Prog } from "@/components/ui";
import { RANK_FINISH, rankFromPR, type MedalCode } from "@/lib/game";
import { fmtNum } from "@/lib/format";
import { tierText, type MedalTitle, type UserMedal } from "@/lib/medal-types";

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
  const next = r.toNext === null ? "Leyenda de la temporada" : r.name === "Maestro Cazador" && r.division === "I" ? `${r.toNext} PR para Leyenda` : `${r.progress} / 100 PR para la siguiente división`;
  const vit = (d.showcase ?? []).slice(0, 3);
  return (
    <div className="hcard n6" style={{ background: RANK_FINISH[r.name] }}>
      <div className="hcard-in n6">
        <div className="row between">
          <span className="lbl" style={{ fontSize: 16 }}>Tarjeta de cazador</span>
          <span className="lbl" style={{ fontSize: 16 }}>T{d.season ?? 1}</span>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <Identicon seed={d.userId} size={34} />
          <b style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>{d.username}</b>
        </div>
        {d.title && (
          <div className="row" style={{ gap: 7 }}>
            {d.title.spec ? <MedalArt spec={d.title.spec} size={20} /> : d.title.legacy ? <Medal code={d.title.legacy as MedalCode} size={22} /> : null}
            <span className="px lime" style={{ fontSize: 20 }}>{d.title.text}</span>
          </div>
        )}
        <div className="row between" style={{ alignItems: "baseline" }}>
          <span className="rank">{r.name} {r.division}</span>
          <span className="mono lime nw" style={{ fontWeight: 700 }}>{fmtNum(d.pr)} PR</span>
        </div>
        <Prog filled={Math.round((r.progress / 100) * 20)} />
        <span className="xs">{next}</span>
        {showMedals && vit.length > 0 && (
          <div className="hcard-vitrina">
            <span className="lbl" style={{ fontSize: 16 }}>Vitrina</span>
            <div className="vitrina">
              {vit.map((m, i) => (
                <div key={i} className="col" style={{ alignItems: "center", gap: 3, minWidth: 0 }}>
                  <span className="medal-slot" style={{ height: 66 }}><MedalArt spec={m.spec} size={44} label={medalLabel(m)} /></span>
                  <span className="xs" style={{ fontSize: 11, lineHeight: 1.15, textAlign: "center", overflowWrap: "anywhere" }}>{tierText(m)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
