import { Icon } from "@/components/Icon";
import type { Guide } from "@/lib/guide";

/** "Cómo funciona este torneo": lo esencial a la vista y el detalle en apartados que se abren (server o client). */
export function TournamentGuide({ guide, open = [] }: { guide: Guide; open?: string[] }) {
  return (
    <section className="col" style={{ gap: 10 }} aria-labelledby="guia-torneo">
      <div className="box n4 col" style={{ gap: 10, boxShadow: "inset 3px 0 0 var(--lime)" }}>
        <span id="guia-torneo" className="lbl" style={{ fontSize: 16 }}>Lo esencial</span>
        <ul className="plain col" style={{ gap: 10 }}>
          {guide.essentials.map((e) => (
            <li key={e.text} className="row" style={{ gap: 10, alignItems: "flex-start" }}>
              <span className="lime" style={{ marginTop: 2, flex: "none", width: 20, display: "inline-flex", justifyContent: "center" }} aria-hidden="true"><Icon name={e.icon} size={18} /></span>
              <span className="sm" style={{ color: "var(--ink)" }}>{e.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <span className="lbl" style={{ marginTop: 4 }}>Cómo funciona este torneo</span>
      {guide.sections.map((s) => (
        <details key={s.id} id={s.id} className="box n4" open={open.includes(s.id)}>
          <summary>
            <span className="row" style={{ gap: 10 }}>
              <span className="lime" aria-hidden="true"><Icon name={s.icon} size={20} /></span>
              <b style={{ color: "var(--ink)" }}>{s.title}</b>
            </span>
          </summary>
          <ul className="plain col" style={{ gap: 10, marginTop: 12 }}>
            {s.items.map((it, i) => (
              <li key={i} className="col" style={{ gap: 2 }}>
                {it.title && <b className="sm" style={{ color: "var(--ink)" }}>{it.title}</b>}
                <span className="sm">{it.text}</span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
