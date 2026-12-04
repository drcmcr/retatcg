import { BADGE_INFO, BADGES, type BadgeCode } from "@reta/torneo";
import { BADGE_ART, BADGE_D } from "@/lib/badges";

/** Insignia permanente: color plano (a diferencia del foil de las medallas de temporada). */
export function Badge({ code, size = 44, on = true }: { code: BadgeCode; size?: number; on?: boolean }) {
  const art = BADGE_ART[code];
  const px = Math.max(16, Math.round((size * 0.6) / 16) * 16);
  return (
    <span className={`badge n4 ${on ? "" : "off"}`} role="img" aria-label={`${BADGE_INFO[code].name}${on ? "" : ", pendiente"}`}
      style={{ width: size, height: size, background: on ? art.color : undefined }}>
      <svg width={px} height={px} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
        <path fill="currentColor" d={BADGE_D[art.icon]} />
      </svg>
    </span>
  );
}

/** Fila con las insignias ganadas (nada si no tiene). */
export function BadgeRow({ owned, size = 28 }: { owned: readonly string[]; size?: number }) {
  const list = BADGES.filter((b) => owned.includes(b));
  if (!list.length) return null;
  return (
    <div className="row wrap" style={{ gap: 6 }} aria-label="Insignias">
      {list.map((b) => <Badge key={b} code={b} size={size} />)}
    </div>
  );
}
