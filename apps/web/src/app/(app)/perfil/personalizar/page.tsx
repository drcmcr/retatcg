import Link from "@/components/Link";
import { TopBar } from "@/components/ui";
import { Vitrina } from "@/components/Vitrina";
import { requireMe } from "@/lib/auth";
import { bestFirst } from "@/lib/medal-types";
import { cardMedals, userMedals } from "@/lib/medals";
import { supabaseServer } from "@/lib/supabase/server";
import { TitlePicker } from "../titulos/TitlePicker";

export const metadata = { title: "Personalizar tarjeta" };

/** Personalizar la tarjeta: título y vitrina en un solo lugar (se abre con el lápiz de la tarjeta). */
export default async function Personalizar() {
  const me = await requireMe("/perfil/personalizar");
  const supabase = await supabaseServer();
  const [{ data }, medals] = await Promise.all([supabase.from("titles").select("medal").eq("user_id", me.id), userMedals(me.id)]);
  const { title, showcase } = cardMedals(medals, { title_medal_id: me.titleMedalId, title_medal: me.titleMedal, title_form: me.titleForm, showcase: me.showcase });
  return (
    <main className="screen">
      <TopBar title="Personalizar" back="/perfil" />
      <section className="col" style={{ gap: 8 }} aria-label="Vitrina">
        <span className="lbl" style={{ fontSize: 16 }}>Vitrina · {showcase.length} de 3</span>
        {medals.length ? (
          <>
            <Vitrina medals={showcase} addHref="/perfil/medallas" />
            <span className="xs">Elige hasta 3 medallas de tu colección: toca una y elige &quot;Poner en vitrina&quot;. Se ven en tu tarjeta y al compartirla.</span>
            <Link href="/perfil/medallas" className="btn g sm n4" style={{ alignSelf: "flex-start" }}>Elegir medallas</Link>
          </>
        ) : <div className="box n4 sm">Cada torneo que terminas te da su medalla. Con ella llenas tu vitrina.</div>}
      </section>
      <section className="col" style={{ gap: 8 }} aria-label="Título">
        <span className="lbl" style={{ fontSize: 16 }}>Título</span>
        <TitlePicker
          medals={bestFirst(medals.filter((m) => m.tier !== "participante"))}
          legacy={(data ?? []).map((x) => x.medal as string)}
          current={{ medalId: me.titleMedalId, legacy: me.titleMedal, form: me.titleForm, text: title?.text ?? null, spec: title?.spec ?? null }}
          username={me.username}
        />
      </section>
    </main>
  );
}
