import Link from "@/components/Link";
import type { MedalSpec } from "@reta/torneo";
import { medalBody } from "@/lib/medal-art";
import { editionText, tierText, type UserMedal } from "@/lib/medal-types";

/** Medalla en pixel. El tamaño es el ancho; con listón la medalla es más alta. */
export function MedalArt({ spec, size = 48, label }: { spec: MedalSpec; size?: number; label?: string }) {
  const { inner, h } = medalBody(spec);
  return (
    <svg
      width={size} height={Math.round((size * h) / 32)} viewBox={`0 0 32 ${h}`} shapeRendering="crispEdges"
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ display: "block", flex: "none" }}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}

/** Texto accesible de una medalla: "Copa Pioneros, Top 4, Nº 002 de 014". */
export function medalLabel(m: Pick<UserMedal, "name" | "tier" | "spec" | "edition" | "total">): string {
  return [m.name, tierText(m), editionText(m)].filter(Boolean).join(", ");
}

/** Celda de colección: medalla con su nombre y lugar; abre el detalle. Reserva la altura del listón. */
export function MedalCell({ m, size = 52 }: { m: UserMedal; size?: number }) {
  return (
    <Link href={`/medalla/${m.id}`} className="medal-cell n4" aria-label={medalLabel(m)}>
      <span className="medal-slot" style={{ height: Math.round((size * 48) / 32) }}><span data-vt="vt-medalla" style={{ display: "block" }}><MedalArt spec={m.spec} size={size} /></span></span>
      <span className="medal-name">{m.name}</span>
      <span className="medal-tier">{tierText(m)}</span>
    </Link>
  );
}
