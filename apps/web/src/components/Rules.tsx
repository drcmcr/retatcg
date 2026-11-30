import { Icon } from "@/components/Icon";
import type { RuleItem } from "@/lib/rules";

/** Reglas del torneo con ícono y texto (server o client). */
export function RulesList({ items, title = "Reglas del torneo" }: { items: RuleItem[]; title?: string }) {
  return (
    <section className="box n4 col" style={{ gap: 10 }} aria-label={title}>
      <span className="lbl" style={{ fontSize: 16 }}>{title}</span>
      <ul className="plain col" style={{ gap: 10 }}>
        {items.map((r) => (
          <li key={r.title} className="row" style={{ gap: 10, alignItems: "flex-start" }}>
            <span className="lime" style={{ marginTop: 2 }} aria-hidden="true"><Icon name={r.icon} size={18} /></span>
            <span className="col" style={{ gap: 2 }}><b style={{ color: "var(--ink)" }}>{r.title}</b><span className="sm">{r.text}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
