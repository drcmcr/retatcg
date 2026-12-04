// Insignias exclusivas de torneo. Cada diseño (forma, color e ícono) es de un solo torneo, para distinguirlas a simple vista:
//   · fundador (Reta Zero): moneda con borde de degradado verde y un 0 pixel.
//   · cumbre (Copa Pioneros): boleto holográfico con la bandera sobre la cumbre.
import type { EventDesign } from "@reta/torneo";
import { COIN_D, EVENT_D } from "@/lib/badges";

export type EventBadge = { name: string; subtitle?: string | null; edition?: number; total?: number; design?: EventDesign | string | null; tier?: "premium" | "base" | string | null };

const pad = (n: number) => String(n).padStart(3, "0");
const label = (b: EventBadge) => `Insignia exclusiva ${b.name}${b.tier === "base" ? "" : " premium"}${b.edition && b.total ? `, edición ${b.edition} de ${b.total}` : ""}`;
/** Sin versión (vista previa) se muestra la premium. */
const foil = (b: EventBadge) => `ev-foil${b.tier === "base" ? " base" : ""}`;

/** Diseños disponibles para el formulario. */
export const EVENT_DESIGN_INFO: Record<EventDesign, { name: string; desc: string }> = {
  fundador: { name: "Fundador", desc: "Moneda con borde verde y un 0" },
  cumbre: { name: "Cumbre", desc: "Boleto holográfico con bandera" },
};

function Coin({ s }: { s: number }) {
  const id = `verde-${s}`;
  return (
    <svg width={s} height={s} viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#D4FF80" /><stop offset=".35" stopColor="#AAFF01" /><stop offset=".7" stopColor="#3DDC97" /><stop offset="1" stopColor="#AAFF01" />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d={COIN_D.rim} />
      <path fill="#121218" d={COIN_D.body} />
      <path fill={`url(#${id})`} d={COIN_D.num} />
      <path fill="#FFFFFF" d={COIN_D.hi} />
    </svg>
  );
}

function Numbering({ b, preview, color }: { b: EventBadge; preview?: boolean; color?: string }) {
  if (b.edition && b.total) return <span className="ev-num" style={color ? { color } : undefined}>Nº {pad(b.edition)} <small>de {pad(b.total)}</small></span>;
  return preview ? <span className="xs" style={{ color: "var(--lime)" }}>Tu número sale de tu lugar final</span> : null;
}

/** Vista grande: boleto (cumbre) o moneda con datos (fundador). */
export function EventTicket({ b, surface, preview }: { b: EventBadge; surface?: boolean; preview?: boolean }) {
  if (b.design === "fundador") {
    return (
      <div className={`ev-coin-card n4${surface ? " on-surface" : ""}`} role="img" aria-label={label(b)}>
        <span className="ev-coin"><Coin s={88} /></span>
        <div className="col" style={{ gap: 4, minWidth: 0 }} aria-hidden="true">
          <span className="px20" style={{ fontSize: 26, lineHeight: 1, color: "var(--white)" }}>{b.name}</span>
          {b.subtitle && <span className="xs">{b.subtitle}</span>}
          <Numbering b={b} preview={preview} />
        </div>
      </div>
    );
  }
  return (
    <div className={`ev-ticket${surface ? " on-surface" : ""}`} role="img" aria-label={label(b)}>
      <div className={foil(b)} aria-hidden="true">
        <svg width={72} height={60} viewBox="0 0 24 20" shapeRendering="crispEdges"><path fill={b.tier === "base" ? "#01EEFE" : "#0E0E12"} d={EVENT_D} /></svg>
      </div>
      <div className="ev-ticket-r" aria-hidden="true">
        <span className="row" style={{ gap: 8, alignItems: "center" }}>
          <span className="px20" style={{ fontSize: 24, lineHeight: 1, color: "var(--ink)" }}>{b.name}</span>
          {b.tier !== "base" && <span className="ev-tier">Premium</span>}
        </span>
        {b.subtitle && <span className="xs">{b.subtitle}</span>}
        <Numbering b={b} preview={preview} />
      </div>
    </div>
  );
}

/** Versión chica (vitrina de la tarjeta y filas): moneda o boleto, cada una con su forma. */
export function EventTile({ b, size = 30 }: { b: EventBadge; size?: number }) {
  if (b.design === "fundador") return <span role="img" aria-label={label(b)} style={{ display: "inline-grid", flex: "none" }}><Coin s={size + 4} /></span>;
  return (
    <span className={`${foil(b)} ev-mini`} style={{ height: size, width: Math.round(size * 1.5) }} role="img" aria-label={label(b)}>
      <svg width={Math.round(size * 0.86)} height={Math.round(size * 0.72)} viewBox="0 0 24 20" shapeRendering="crispEdges" aria-hidden="true"><path fill={b.tier === "base" ? "#01EEFE" : "#0E0E12"} d={EVENT_D} /></svg>
    </span>
  );
}
