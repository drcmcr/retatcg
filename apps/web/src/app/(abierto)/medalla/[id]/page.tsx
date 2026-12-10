import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { MedalArt, medalLabel } from "@/components/MedalArt";
import { TopBar } from "@/components/ui";
import { getMe } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { CATEGORY } from "@/lib/game";
import { editionText, MEDAL_COLS, tierText, type UserMedal } from "@/lib/medal-types";
import { supabaseServer } from "@/lib/supabase/server";
import { MedalActions } from "./MedalActions";

const BASE_TEXT: Record<string, string> = {
  cuadrado: "Cuadrado: torneo casual", rombo: "Rombo: torneo comunitario", hexagono: "Hexágono: torneo clasificatorio",
  estrella4: "Estrella de 4 picos: torneo mayor", estrelladoble: "Estrella doble: medalla especial",
};
const GEM_TEXT: Record<string, string> = { circulo: "Círculo", triangulo: "Triángulo", rombo: "Rombo", hexagono: "Hexágono", cuadrado: "Cuadrado" };
const COLOR_TEXT: Record<string, string> = { lima: "lima", cian: "cian", violeta: "violeta claro", blanco: "blanco" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("medals").select("name,tier").eq("id", id).maybeSingle();
  return { title: data ? `Medalla ${data.name}` : "Medalla" };
}

export default async function Medalla({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("medals").select(`${MEDAL_COLS},user_id`).eq("id", id).maybeSingle();
  if (!data) notFound();
  const m = data as UserMedal & { user_id: string };
  const [{ data: owner }, { data: t }, me] = await Promise.all([
    supabase.from("profiles").select("username,showcase,title_medal_id,title_form,is_private").eq("id", m.user_id).maybeSingle(),
    m.tournament_id ? supabase.from("tournaments").select("code,name,started_at,finished_at,starts_at").eq("id", m.tournament_id).maybeSingle() : Promise.resolve({ data: null }),
    getMe(),
  ]);
  const mine = me?.id === m.user_id;
  if (owner?.is_private && !mine) notFound();
  const s = m.spec;
  const kindText = m.kind === "temporada" ? "Medalla de temporada" : m.kind === "reclutador" ? "Medalla de comunidad" : s.special ? "Medalla especial" : `Torneo ${CATEGORY[s.category ?? ""]?.label.toLowerCase() ?? ""}`;
  const gemText = s.gems === "constelacion" ? "Constelación de 4 gemas: exclusiva de torneos especiales"
    : `${GEM_TEXT[s.gem]} ${COLOR_TEXT[s.color]}${s.gems === "dos" ? " con gema engastada" : ""}: la gema de ${m.kind === "torneo" ? "este torneo" : "esta medalla"}`;
  const finishText = m.tier === "campeon" ? "Degradado de marca holográfico: campeón" : m.tier === "top" ? (s.holoTop ? "Holográfico: top, como se anunció" : "Metálico: top") : "Plano: participante";
  const rows: [string, string][] = [
    ...(m.placement && m.kind === "torneo" ? [["Lugar", `${m.placement}.º de ${m.total ?? "—"}`] as [string, string]] : []),
    ...(editionText(m) ? [["Edición", editionText(m)!] as [string, string]] : []),
    ...(t?.finished_at ? [["Fecha", fmtDate(t.finished_at)] as [string, string]] : [["Fecha", fmtDate(m.earned_at)] as [string, string]]),
    ["Tipo", kindText],
    ...(owner && !mine ? [["Jugador", owner.username as string] as [string, string]] : []),
  ];
  return (
    <main className="screen">
      <TopBar title="" back={mine ? "/perfil/medallas" : owner ? `/jugador/${owner.username}` : "/"} />
      <div className="box n4 col" style={{ alignItems: "center", gap: 12, padding: "24px 12px 18px" }}>
        <span className="vt-medalla" style={{ display: "block" }}><MedalArt spec={s} size={176} label={medalLabel(m)} /></span>
        <span className="px" style={{ fontSize: 22, color: "var(--ink-2)" }}>{tierText(m)} · {m.tier === "campeon" ? 3 : m.tier === "top" ? 2 : 1} {m.tier === "participante" ? "marca" : "marcas"}</span>
      </div>
      <div className="col" style={{ gap: 4 }}>
        {m.subtitle && <span className="px" style={{ fontSize: 20, color: "var(--cyan)" }}>{m.subtitle}</span>}
        <h1 className="t1" style={{ margin: 0 }}>{m.name}</h1>
      </div>
      <dl className="col" style={{ gap: 0, margin: 0 }}>
        {rows.map(([k, v]) => (
          <div key={k} className="row between" style={{ padding: "11px 0", borderBottom: "1px solid var(--line)", gap: 12 }}>
            <dt className="sm">{k}</dt><dd style={{ margin: 0, fontWeight: 700, textAlign: "right" }}>{v}</dd>
          </div>
        ))}
      </dl>
      <section className="col" style={{ gap: 8 }} aria-label="Cómo se lee">
        <span className="lbl" style={{ fontSize: 16 }}>Cómo se lee</span>
        {[BASE_TEXT[s.base]!, gemText, ...(s.ribbon ? [`Listón ${COLOR_TEXT[s.ribbon[0]]} y ${COLOR_TEXT[s.ribbon[1]]}${m.tier === "campeon" ? ", con franja blanca de campeón" : ""}`] : []), finishText].map((x) => (
          <div key={x} className="box n4 sm" style={{ padding: "10px 12px" }}>{x}</div>
        ))}
      </section>
      {mine && (
        <MedalActions id={m.id} inShowcase={(owner?.showcase ?? []).includes(m.id)} showcaseCount={(owner?.showcase ?? []).length} showcase={owner?.showcase ?? []}
          titleable={m.tier !== "participante"} isTitle={owner?.title_medal_id === m.id} form={(owner?.title_form as "a" | "b") ?? "a"} champion={m.tier === "campeon"} />
      )}
      {t && <Link href={`/torneo/${t.code}`} className="btn g n4">Ver torneo</Link>}
    </main>
  );
}
