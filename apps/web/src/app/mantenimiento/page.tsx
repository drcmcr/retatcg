import { Logo } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";
import { ComebackCheck } from "./ComebackCheck";

export const metadata = { title: "En mantenimiento", robots: { index: false } };
export const dynamic = "force-dynamic";

async function status(): Promise<{ on: boolean; message: string | null; until: string | null }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/maintenance_status`, {
      method: "POST", headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" }, body: "{}", cache: "no-store", signal: AbortSignal.timeout(2000),
    });
    if (res.ok) return await res.json();
  } catch { /* sin datos: se muestra el texto general */ }
  return { on: true, message: null, until: null };
}

const hhmm = (iso: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default async function Mantenimiento({ searchParams }: { searchParams: Promise<{ volver?: string }> }) {
  const { volver } = await searchParams;
  const s = await status();
  const back = volver && volver.startsWith("/") && !volver.startsWith("//") ? volver : "/";
  return (
    <main className="mant">
      <div className="mant-card n6 col" style={{ gap: 18 }}>
        <Logo h={30} />
        <div className="row" style={{ gap: 10, alignItems: "center", color: "var(--warn)" }}>
          <Icon name="gear" size={22} /><span className="lbl" style={{ color: "var(--warn)" }}>En mantenimiento</span>
        </div>
        <h1 className="t1">Estamos haciendo mejoras</h1>
        <p className="sm" style={{ color: "var(--ink-3)", margin: 0 }}>
          {s.message ?? "Reta vuelve en unos minutos. Tus torneos, resultados, PR y medallas están guardados."}
        </p>
        {s.until && (
          <div className="mant-time col" style={{ gap: 4 }}>
            <span className="xs">Volvemos aproximadamente a las</span>
            <span><b className="mono" style={{ fontSize: 24, color: "var(--ink)" }}>{hhmm(s.until)}</b> <span className="xs">hora del centro de México</span></span>
          </div>
        )}
        <ul className="sm plain col" style={{ gap: 8, margin: 0, color: "var(--ink-3)" }}>
          <li className="row" style={{ gap: 8 }}><Icon name="clock" size={18} style={{ flexShrink: 0 }} /><span>Si estás en un torneo, el reloj de tu ronda se recorre lo que dure el mantenimiento.</span></li>
          <li className="row" style={{ gap: 8 }}><Icon name="check" size={18} style={{ flexShrink: 0 }} /><span>Los marcadores reportados no se confirman solos mientras tanto.</span></li>
        </ul>
        <ComebackCheck back={back} />
      </div>
    </main>
  );
}
