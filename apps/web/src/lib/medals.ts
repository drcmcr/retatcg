import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { titleText } from "@/lib/game";
import { bestFirst, MEDAL_COLS, titleFromMedal, type MedalTitle, type UserMedal } from "@/lib/medal-types";

export async function userMedals(userId: string): Promise<UserMedal[]> {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("medals").select(MEDAL_COLS).eq("user_id", userId).order("earned_at", { ascending: false });
  return (data ?? []) as UserMedal[];
}

export type ProfileMedalFields = { title_medal_id?: string | null; title_medal?: string | null; title_form?: string | null; showcase?: string[] | null };

/** Título y vitrina de un jugador. Sin vitrina elegida se muestran sus 3 mejores medallas. */
export function cardMedals(medals: UserMedal[], p: ProfileMedalFields): { title: MedalTitle | null; showcase: UserMedal[] } {
  const byId = new Map(medals.map((m) => [m.id, m]));
  let title: MedalTitle | null = null;
  const tm = p.title_medal_id ? byId.get(p.title_medal_id) : undefined;
  if (tm) {
    const text = titleFromMedal(tm, p.title_form ?? "a");
    if (text) title = { text, spec: tm.spec };
  } else {
    const text = titleText(p.title_medal ?? null, p.title_form ?? "a");
    if (text) title = { text, spec: null, legacy: p.title_medal };
  }
  const chosen = (p.showcase ?? []).map((id) => byId.get(id)).filter((m): m is UserMedal => !!m);
  return { title, showcase: chosen.length ? chosen.slice(0, 3) : bestFirst(medals).slice(0, 3) };
}
