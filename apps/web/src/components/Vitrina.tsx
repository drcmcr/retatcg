import Link from "@/components/Link";
import { Icon } from "@/components/Icon";
import { MedalArt, medalLabel } from "@/components/MedalArt";
import { tierText } from "@/lib/medal-types";
import type { CardMedal } from "@/components/HunterCard";

/**
 * Vitrina en banner violeta: "VITRINA" en vertical y hasta 3 medallas en cuadros oscuros.
 * Con `addHref`, los espacios libres llevan "+" para elegir medallas (solo en tu propio perfil).
 */
export function Vitrina({ medals, addHref, size = 48 }: { medals: CardMedal[]; addHref?: string; size?: number }) {
  const vit = medals.slice(0, 3);
  const free = addHref ? 3 - vit.length : 0;
  return (
    <div className="vit n4" role="group" aria-label="Vitrina">
      <span className="vit-l" aria-hidden="true">Vitrina</span>
      <div className="vit-g">
        {vit.map((m, i) => (
          <div key={i} className="vit-s n4">
            <MedalArt spec={m.spec} size={size} label={medalLabel(m)} />
            <span>{tierText(m)}</span>
          </div>
        ))}
        {Array.from({ length: free }, (_, i) => (
          <Link key={`l${i}`} href={addHref!} className="vit-s empty n4" aria-label="Elegir una medalla para la vitrina"><Icon name="plus" size={20} /></Link>
        ))}
      </div>
    </div>
  );
}
