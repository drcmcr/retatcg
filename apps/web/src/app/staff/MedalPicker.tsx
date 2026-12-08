"use client";
import {
  CATEGORY_BASE, defaultMedalConfig, GRADIENT_START, MEDAL_COLORS, MEDAL_GEMS, MEDAL_GRADIENTS, tournamentMedalSpec, validateMedalConfig,
  type MedalColor, type MedalConfig, type MedalGem, type MedalGradient, type TournamentCategory,
} from "@reta/torneo";
import { MedalArt } from "@/components/MedalArt";
import { Icon } from "@/components/Icon";
import { MEDAL_HEX } from "@/lib/medal-art";

export type UsedGem = { gem: string; color: string; category: string };
const GEM_LABEL: Record<MedalGem, string> = { circulo: "Círculo", triangulo: "Triángulo", rombo: "Rombo", hexagono: "Hexágono", cuadrado: "Cuadrado" };
const COLOR_LABEL: Record<MedalColor, string> = { lima: "Lima", cian: "Cian", violeta: "Violeta", blanco: "Blanco" };
const GRAD_LABEL: Record<MedalGradient, string> = { lc: "Lima → cian", cv: "Cian → violeta", iso: "Isotipo" };
const GRAD_CSS: Record<MedalGradient, string> = { lc: "linear-gradient(90deg,#AAFF01,#01EEFE)", cv: "linear-gradient(90deg,#01EEFE,#9A78FF)", iso: "linear-gradient(90deg,#AAFF01,#01EEFE 38%,#9A78FF 72%,#5820FF)" };
const BASE_LABEL: Record<string, string> = { cuadrado: "cuadrado", rombo: "rombo", hexagono: "hexágono", estrella4: "estrella de 4 picos" };

/** La medalla que elige el organizador, con vista previa de campeón, top y participante. */
export function effectiveMedal(category: string, special: boolean, value: MedalConfig | null, used: UsedGem[]): MedalConfig {
  const cat = category as TournamentCategory;
  return value ?? defaultMedalConfig(cat, special, used.filter((u) => u.category === cat) as { gem: MedalGem; color: MedalColor }[]);
}

export function medalErrors(category: string, special: boolean, cfg: MedalConfig, used: UsedGem[]): string[] {
  const cat = category as TournamentCategory;
  return validateMedalConfig(cfg, cat, special, used.filter((u) => u.category === cat) as { gem: MedalGem; color: MedalColor }[]);
}

export function MedalPicker({ category, special, value, used, onChange }: { category: string; special: boolean; value: MedalConfig | null; used: UsedGem[]; onChange: (v: MedalConfig) => void }) {
  const cat = category as TournamentCategory;
  const cfg = effectiveMedal(category, special, value, used);
  const taken = used.filter((u) => u.category === cat);
  const errs = medalErrors(category, special, cfg, used);
  const set = (patch: Partial<MedalConfig>) => onChange({ ...cfg, ...patch });
  const ribbon = cfg.ribbon ?? ["lima", "cian"];
  const tiers = [["campeon", "Campeón"], ["top", "Top"], ["participante", "Participante"]] as const;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="box card n4 row" style={{ justifyContent: "space-around", alignItems: "flex-end", padding: "14px 8px" }} aria-label="Vista previa de la medalla">
        {tiers.map(([t, l]) => (
          <div key={t} className="col" style={{ alignItems: "center", gap: 4 }}>
            <MedalArt spec={tournamentMedalSpec(cat, special, cfg, cat === "casual" && !special && t !== "participante" ? "participante" : t, 4)} size={56} label={`${l}: vista previa`} />
            <span className="xs">{cat === "casual" && !special && t !== "participante" ? "No aplica" : l}</span>
          </div>
        ))}
      </div>
      {!special ? (
        <>
          <span className="xs">Base: {BASE_LABEL[CATEGORY_BASE[cat]]} (la da la categoría).{cat === "casual" ? " Los casuales solo dan medalla de participante." : ""}</span>
          <span className="flabel">Forma de la gema</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {MEDAL_GEMS.map((g) => {
              const dis = g === CATEGORY_BASE[cat];
              return <button key={g} type="button" className={`chip o${cfg.gem === g ? " on" : ""}`} aria-pressed={cfg.gem === g} disabled={dis} title={dis ? "Es la forma de la base" : undefined} onClick={() => set({ gem: g })} style={{ opacity: dis ? 0.45 : 1 }}>{GEM_LABEL[g]}</button>;
            })}
          </div>
          <span className="flabel">Color de la gema</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {MEDAL_COLORS.map((c) => {
              const dup = taken.some((u) => u.gem === cfg.gem && u.color === c);
              const start = GRADIENT_START[cfg.gradient] === c;
              return (
                <button key={c} type="button" className={`chip o${cfg.color === c ? " on" : ""}`} aria-pressed={cfg.color === c} disabled={dup || start} onClick={() => set({ color: c })}
                  title={dup ? "Ya la usa otro torneo de esta categoría" : start ? "Es el color con el que empieza el degradado" : undefined} style={{ gap: 6, opacity: dup || start ? 0.45 : 1 }}>
                  <span aria-hidden="true" style={{ width: 14, height: 14, background: MEDAL_HEX[c], display: "inline-block" }} />{COLOR_LABEL[c]}{dup ? " · usado" : ""}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <span className="xs">Especial: estrella doble, constelación de 4 gemas y listón con los colores que elijas.</span>
          {[0, 1].map((i) => (
            <div key={i} className="col" style={{ gap: 6 }}>
              <span className="flabel">Listón · color {i + 1}</span>
              <div className="row wrap" style={{ gap: 6 }}>
                {MEDAL_COLORS.map((c) => {
                  const other = ribbon[1 - i] === c;
                  return (
                    <button key={c} type="button" className={`chip o${ribbon[i] === c ? " on" : ""}`} aria-pressed={ribbon[i] === c} disabled={other}
                      onClick={() => set({ ribbon: (i === 0 ? [c, ribbon[1]] : [ribbon[0], c]) as [MedalColor, MedalColor] })} style={{ gap: 6, opacity: other ? 0.45 : 1 }}>
                      <span aria-hidden="true" style={{ width: 14, height: 14, background: MEDAL_HEX[c], display: "inline-block" }} />{COLOR_LABEL[c]}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}
      <span className="flabel">Degradado de campeón</span>
      <div className="row wrap" style={{ gap: 6 }}>
        {MEDAL_GRADIENTS.map((g) => (
          <button key={g} type="button" className={`chip o${cfg.gradient === g ? " on" : ""}`} aria-pressed={cfg.gradient === g}
            onClick={() => set({ gradient: g, ...(!special && GRADIENT_START[g] === cfg.color ? { color: (MEDAL_COLORS.find((c) => c !== GRADIENT_START[g] && !taken.some((u) => u.gem === cfg.gem && u.color === c)) ?? cfg.color) } : {}) })}
            style={{ gap: 6 }}>
            <span aria-hidden="true" style={{ width: 28, height: 12, background: GRAD_CSS[g], display: "inline-block" }} />{GRAD_LABEL[g]}
          </button>
        ))}
      </div>
      {errs.map((e) => <span key={e} className="hint err"><Icon name="warn" size={15} />{e}</span>)}
    </div>
  );
}
