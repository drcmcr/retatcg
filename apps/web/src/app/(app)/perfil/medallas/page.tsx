import { Medal } from "@/components/Medal";
import { MedalArt } from "@/components/MedalArt";
import { TopBar } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { MEDAL_INFO, type MedalCode } from "@/lib/game";
import { cardMedals, userMedals } from "@/lib/medals";
import { supabaseServer } from "@/lib/supabase/server";
import { Collection } from "./Collection";

export const metadata = { title: "Medallas" };

export default async function Medallas() {
  const me = await requireMe("/perfil/medallas");
  const supabase = await supabaseServer();
  const [medals, { data: seasons }, { data: titles }] = await Promise.all([
    userMedals(me.id),
    supabase.from("seasons").select("id,name").order("id", { ascending: false }),
    supabase.from("titles").select("medal").eq("user_id", me.id),
  ]);
  const { showcase } = cardMedals(medals, { showcase: me.showcase });
  const legacy = [...new Set([...(me.medals ?? []), ...((titles ?? []).map((t) => t.medal as string))])].filter((m) => m in MEDAL_INFO) as MedalCode[];
  return (
    <main className="screen">
      <TopBar title="Medallas" back="/perfil" />
      <section className="box n4 col" style={{ gap: 8 }} aria-label="Vitrina">
        <span className="lbl" style={{ fontSize: 16 }}>Tu vitrina</span>
        {showcase.length ? (
          <div className="vitrina">{showcase.map((m) => <span key={m.id} className="medal-slot" style={{ height: 84 }}><MedalArt spec={m.spec} size={56} label={m.name} /></span>)}</div>
        ) : <span className="sm">Aún no tienes medallas.</span>}
        <span className="xs">{me.showcase.length ? "Toca una medalla y elige \"Quitar de la vitrina\" o \"Poner en vitrina\". Lleva hasta 3." : "Muestra tus 3 mejores medallas. Para elegirlas, toca una y elige \"Poner en vitrina\"."}</span>
      </section>
      <Collection medals={medals} seasons={(seasons ?? []) as { id: number; name: string }[]} />
      {legacy.length > 0 && (
        <section className="col" style={{ gap: 8 }} aria-label="Logros anteriores">
          <span className="lbl" style={{ fontSize: 16 }}>Logros anteriores</span>
          <div className="row wrap" style={{ gap: 8 }}>
            {legacy.map((m) => <span key={m} className="row box n4" style={{ gap: 6, padding: "6px 10px" }}><Medal code={m} size={28} /><span className="xs">{MEDAL_INFO[m].name}</span></span>)}
          </div>
          <span className="xs">Medallas del sistema anterior. Se quedan en tu historial y sus títulos siguen disponibles.</span>
        </section>
      )}
    </main>
  );
}
