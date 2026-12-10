import Link from "@/components/Link";
import type { MedalSpec } from "@reta/torneo";
import type { CSSProperties } from "react";
import { medalFoil } from "@/lib/foil-palette";
import { finishOf, medalBody } from "@/lib/medal-art";
import { editionText, tierText, type UserMedal } from "@/lib/medal-types";

/**
 * Medalla en pixel. El tamaño es el ancho; con listón la medalla es más alta.
 * El foil va en capas HTML recortadas con la silueta (máscara): así lo mueve el chip gráfico y no se redibuja el SVG.
 */
export function MedalArt({ spec, size = 48, label }: { spec: MedalSpec; size?: number; label?: string }) {
  const { inner, h, sil } = medalBody(spec);
  const H = Math.round((size * h) / 32);
  // Retraso del destello: sale de la forma de la medalla, así cada una brilla a su tiempo.
  let d = 0;
  for (const c of sil.slice(-60)) d = (d * 31 + c.charCodeAt(0)) % 4800;
  return (
    <span className="mf foil-on" style={{ width: size, height: H, ...medalFoil(finishOf(spec, spec.tier)), "--sil": `url("data:image/svg+xml,${encodeURIComponent(sil)}")`, "--fxd": `${-d}ms` } as CSSProperties}>
      <svg
        width={size} height={H} viewBox={`0 0 32 ${h}`} shapeRendering="crispEdges"
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
        style={{ display: "block" }}
        dangerouslySetInnerHTML={{ __html: inner }}
      />
      <span className="fx fx-f" aria-hidden="true"><span className="fx-flow" /></span>
      <span className="fx fx-s" aria-hidden="true"><span className="fx-shine" /></span>
    </span>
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
