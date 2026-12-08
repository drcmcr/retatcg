import { TopBar } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { bestFirst } from "@/lib/medal-types";
import { cardMedals, userMedals } from "@/lib/medals";
import { supabaseServer } from "@/lib/supabase/server";
import { TitlePicker } from "./TitlePicker";

export const metadata = { title: "Títulos" };

export default async function Titulos() {
  const me = await requireMe("/perfil/titulos");
  const supabase = await supabaseServer();
  const [{ data }, medals] = await Promise.all([supabase.from("titles").select("medal").eq("user_id", me.id), userMedals(me.id)]);
  const { title } = cardMedals(medals, { title_medal_id: me.titleMedalId, title_medal: me.titleMedal, title_form: me.titleForm });
  return (
    <main className="screen">
      <TopBar title="Títulos" back="/perfil" />
      <TitlePicker
        medals={bestFirst(medals.filter((m) => m.tier !== "participante"))}
        legacy={(data ?? []).map((x) => x.medal as string)}
        current={{ medalId: me.titleMedalId, legacy: me.titleMedal, form: me.titleForm, text: title?.text ?? null, spec: title?.spec ?? null }}
        username={me.username}
      />
    </main>
  );
}
