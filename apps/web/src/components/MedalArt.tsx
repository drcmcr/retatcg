import Link from "@/components/Link";
import type { MedalSpec } from "@reta/torneo";
import { medalBody } from "@/lib/medal-art";
import { editionText, tierText, type UserMedal } from "@/lib/medal-types";

/** Medalla en pixel. El tamaño es el ancho; con listón la medalla es más alta. */
export function MedalArt({ spec, size = 48, label }: { spec: MedalSpec; size?: number; label?: string }) {
  const { inner, h } = medalBody(spec);
  return (
    <svg
      className="foil-on"
      width={size} height={Math.round((size * h) / 32)} viewBox={`0 0 32 ${h}`} shapeRendering="crispEdges"
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ display: "block", flex: "none" }}
      dangerouslySetInnerHTML={{ __html: withFoil(spec, inner, h) }}
    />
  );
}

/**
 * Capa de foil: un degradado tornasol del triple de tamaño, recortado a la silueta de la medalla (máscara por
 * transparencia, reusando el mismo dibujo con <use>) y mezclado encima. Se mueve con --fx/--fy (ver lib/foil.ts).
 * Los id salen de la forma de la medalla: si dos medallas iguales comparten id, su contenido es idéntico.
 */
function withFoil(spec: MedalSpec, inner: string, h: number): string {
  const id = `f${hashSpec(spec)}`;
  return `<g id="${id}b">${inner}</g>`
    + `<mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="${h}" style="mask-type:alpha"><use href="#${id}b"/></mask>`
    + `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="-32" y1="${-h}" x2="64" y2="${2 * h}">`
    + `<stop offset="0" stop-color="#9AF7E6" stop-opacity="0"/><stop offset=".1" stop-color="#9AF7E6"/><stop offset=".17" stop-color="#C9B6FF"/>`
    + `<stop offset=".24" stop-color="#FFC6E5"/><stop offset=".31" stop-color="#FFF1A8"/><stop offset=".4" stop-color="#FFF1A8" stop-opacity="0"/>`
    + `<stop offset=".6" stop-color="#9AF7E6" stop-opacity="0"/><stop offset=".68" stop-color="#C9B6FF"/><stop offset=".76" stop-color="#9AF7E6"/><stop offset=".85" stop-color="#FFC6E5" stop-opacity="0"/></linearGradient>`
    + `<g class="foil-g" mask="url(#${id}m)"><rect class="foil-r" x="-32" y="${-h}" width="96" height="${3 * h}" fill="url(#${id}g)"/></g>`;
}

function hashSpec(spec: MedalSpec): string {
  let a = 0x811c9dc5;
  for (const c of JSON.stringify(spec)) { a ^= c.charCodeAt(0); a = Math.imul(a, 16777619) >>> 0; }
  return a.toString(36);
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
