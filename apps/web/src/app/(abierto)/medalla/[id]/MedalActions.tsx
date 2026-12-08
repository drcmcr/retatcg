"use client";
import { setShowcase, setTitleMedal } from "@/actions/profile";
import { useAction } from "@/components/client";

export function MedalActions({ id, inShowcase, showcase, titleable, isTitle, form, champion }: {
  id: string; inShowcase: boolean; showcaseCount: number; showcase: string[]; titleable: boolean; isTitle: boolean; form: "a" | "b"; champion: boolean;
}) {
  const { run, pending } = useAction();
  const full = !inShowcase && showcase.length >= 3;
  async function share() {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); }
    } catch { /* cancelado */ }
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      <button className={`btn ${inShowcase ? "g" : "p"} n4`} disabled={pending || full}
        onClick={() => run(() => setShowcase(inShowcase ? showcase.filter((x) => x !== id) : [...showcase, id]), { ok: inShowcase ? "Quitada de tu vitrina." : "En tu vitrina." })}>
        {inShowcase ? "Quitar de la vitrina" : "Poner en vitrina"}
      </button>
      {full && <span className="xs">Tu vitrina ya tiene 3 medallas: quita una para poner esta.</span>}
      {titleable && (
        champion ? (
          <div className="row" style={{ gap: 8 }}>
            {(["a", "b"] as const).map((f) => {
              const on = isTitle && form === f;
              return <button key={f} className={`btn sm n4 ${on ? "p" : "g"}`} style={{ flex: 1 }} disabled={pending || on}
                onClick={() => run(() => setTitleMedal(id, f), { ok: "Título actualizado." })}>{on ? "En uso: " : "Usar título "}{f === "a" ? "Campeón" : "Campeona"}</button>;
            })}
          </div>
        ) : (
          <button className={`btn sm n4 ${isTitle ? "p" : "g"}`} disabled={pending || isTitle} onClick={() => run(() => setTitleMedal(id, "a"), { ok: "Título actualizado." })}>
            {isTitle ? "Es tu título" : "Usar como título"}
          </button>
        )
      )}
      <button className="btn g n4" onClick={share}>Compartir</button>
    </div>
  );
}
