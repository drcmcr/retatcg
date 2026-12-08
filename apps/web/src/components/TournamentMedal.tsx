import { defaultMedalConfig, tournamentMedalSpec, type MedalConfig, type TournamentCategory } from "@reta/torneo";
import { Icon } from "@/components/Icon";
import { MedalArt } from "@/components/MedalArt";
import type { T } from "@/lib/tournament";

/** La medalla que da el torneo, en sus tres lugares. */
export function TournamentMedal({ t }: { t: Pick<T, "category" | "event_badge" | "medal"> }) {
  const cat = t.category as TournamentCategory;
  const special = !!t.event_badge;
  const cfg = (t.medal?.gradient ? t.medal : defaultMedalConfig(cat, special)) as MedalConfig;
  const top = special ? (t.event_badge?.premium_top ?? 4) : 4;
  const holo = special && !!t.event_badge?.premium_top;
  const tiers = cat === "casual" && !special ? [["participante", "Todos"]] as const
    : ([["campeon", "Campeón"], ["top", special ? `Top ${top}` : "Top"], ["participante", "Participante"]] as const);
  return (
    <section className="col" style={{ gap: 8, marginTop: 10 }} aria-labelledby="medalla-torneo">
      <div className="row" style={{ gap: 8 }}><Icon name="star" size={20} className="lime" /><span id="medalla-torneo" className="lbl">{special ? `Medalla especial · ${t.event_badge!.name}` : "Medalla del torneo"}</span></div>
      <div className="box n4 row" style={{ justifyContent: "space-around", alignItems: "flex-end", padding: "14px 8px" }}>
        {tiers.map(([tier, l]) => (
          <div key={tier} className="col" style={{ alignItems: "center", gap: 4 }}>
            <MedalArt spec={tournamentMedalSpec(cat, special, cfg, tier, top, holo)} size={64} label={`Medalla ${l.toLowerCase()}`} />
            <span className="xs">{l}</span>
          </div>
        ))}
      </div>
      <span className="xs">
        {special ? "Solo se gana en este torneo. " : ""}La recibe quien lo termina sin abandonar, numerada por su lugar final{cat === "casual" && !special ? "" : `; el top ${special ? top : "crece con el torneo (2, 4 u 8)"}`}. Queda en tu colección para siempre.
      </span>
    </section>
  );
}
