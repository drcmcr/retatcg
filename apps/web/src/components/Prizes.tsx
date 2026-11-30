// Premios de un torneo, agrupados por lugar. Los entrega el organizador, no Reta.
import { Icon } from "@/components/Icon";
import { PRIZE_KIND, PRIZE_PLACE_LABEL, sortPrizes, type Prize } from "@/lib/game";

/** Miniaturas de las fotos de un premio; cada una abre la imagen completa. */
export function PrizePhotos({ paths, urls, label }: { paths?: string[]; urls?: Record<string, string>; label: string }) {
  const shown = (paths ?? []).filter((p) => urls?.[p]);
  if (!shown.length) return null;
  return (
    <span className="row wrap" style={{ gap: 8, marginTop: 4 }}>
      {shown.map((p, i) => (
        <a key={p} href={urls![p]} target="_blank" rel="noopener noreferrer" className="prize-ph" aria-label={`Ver foto ${i + 1} de ${label} en grande`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado temporal del almacenamiento privado */}
          <img src={urls![p]} alt="" loading="lazy" decoding="async" />
        </a>
      ))}
    </span>
  );
}

export function PrizeList({ list, note, imageUrls, signedIn }: { list: Prize[]; note?: string | null; imageUrls?: Record<string, string>; signedIn?: boolean }) {
  if (!list.length && !note) return null;
  const sorted = sortPrizes(list);
  return (
    <section className="box n4 col" style={{ gap: 10 }} aria-labelledby="premios">
      <div className="row" style={{ gap: 8 }}><Icon name="gift" size={20} className="lime" /><span id="premios" className="lbl">Premios</span></div>
      {sorted.length > 0 && (
        <ul className="plain col" style={{ gap: 8 }}>
          {sorted.map((p, i) => {
            const k = PRIZE_KIND[p.kind] ?? PRIZE_KIND.otro!;
            return (
              <li key={i} className="row" style={{ gap: 12, alignItems: "flex-start" }}>
                <span className="lp-ico n4" style={{ width: 40, height: 40 }} aria-hidden="true"><Icon name={k.icon} size={20} /></span>
                <span className="col grow" style={{ gap: 2 }}>
                  <span className="xs">{PRIZE_PLACE_LABEL[p.place] ?? p.place} · {k.label}</span>
                  <b style={{ color: "var(--ink)" }}>{p.detail}</b>
                  {p.choice === "lista" && !!p.options?.length && <span className="sm">A elegir entre: {p.options.join(" · ")}</span>}
                  {p.choice === "libre" && <span className="sm">El ganador elige cuál.</span>}
                  <PrizePhotos paths={p.images} urls={imageUrls} label={p.detail} />
                  {!signedIn && !!p.images?.length && <span className="xs"><Icon name="img" size={14} /> Inicia sesión para ver {p.images.length === 1 ? "la foto" : "las fotos"} del premio.</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {note && <p className="sm" style={{ whiteSpace: "pre-wrap" }}>{note}</p>}
      <p className="xs">Los premios los entrega el organizador del torneo. Reta no participa en su entrega.</p>
    </section>
  );
}
