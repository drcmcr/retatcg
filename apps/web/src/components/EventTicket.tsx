import { EVENT_D } from "@/lib/badges";

export type EventBadge = { name: string; subtitle?: string | null; edition?: number; total?: number };

const pad = (n: number) => String(n).padStart(3, "0");

/** Insignia exclusiva de un torneo: boleto con foil y número de edición (o "Tu número sale de tu lugar final" en la vista previa). */
export function EventTicket({ b, surface, preview }: { b: EventBadge; surface?: boolean; preview?: boolean }) {
  const label = b.edition && b.total ? `Edición ${b.edition} de ${b.total}` : "";
  return (
    <div className={`ev-ticket${surface ? " on-surface" : ""}`} role="img" aria-label={`Insignia exclusiva ${b.name}${label ? `, ${label}` : ""}`}>
      <div className="ev-foil" aria-hidden="true">
        <svg width={72} height={60} viewBox="0 0 24 20" shapeRendering="crispEdges"><path fill="#0E0E12" d={EVENT_D} /></svg>
      </div>
      <div className="ev-ticket-r" aria-hidden="true">
        <span className="px20" style={{ fontSize: 24, lineHeight: 1, color: "var(--ink)" }}>{b.name}</span>
        {b.subtitle && <span className="xs">{b.subtitle}</span>}
        {b.edition && b.total
          ? <span className="ev-num">Nº {pad(b.edition)} <small>de {pad(b.total)}</small></span>
          : preview && <span className="xs" style={{ color: "var(--lime)" }}>Tu número sale de tu lugar final</span>}
      </div>
    </div>
  );
}

/** Versión chica (para filas): solo el foil con la cumbre. */
export function EventTile({ b, size = 28 }: { b: EventBadge; size?: number }) {
  return (
    <span className="ev-foil n4" style={{ width: size, height: size }} role="img" aria-label={`Insignia exclusiva ${b.name}${b.edition ? `, Nº ${b.edition}` : ""}`}>
      <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.6)} viewBox="0 0 24 20" shapeRendering="crispEdges" aria-hidden="true"><path fill="#0E0E12" d={EVENT_D} /></svg>
    </span>
  );
}
