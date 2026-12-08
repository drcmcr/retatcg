import "server-only";
import { notFound, redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { loadTournament } from "@/lib/tournament";
import { supabaseServer } from "@/lib/supabase/server";

/** Torneos donde la persona es organizadora o jueza. */
export async function myStaffTournaments(userId: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("tournament_staff").select("role,tournament:tournaments(*)").eq("user_id", userId);
  return ((data ?? []) as unknown as { role: string; tournament: Record<string, unknown> & { id: string } }[]).filter((x) => x.tournament);
}

export async function requireStaffArea() {
  const me = await requireMe("/staff");
  if (me.isOrganizer) return me;
  const list = await myStaffTournaments(me.id);
  if (!list.length) redirect("/inicio");
  return me;
}

export async function requireTournamentStaff(id: string) {
  const me = await requireMe(`/staff/torneo/${id}`);
  const t = await loadTournament(id);
  if (!t) notFound();
  const supabase = await supabaseServer();
  const { data: ok } = await supabase.rpc("is_staff", { t: id, uid: me.id });
  if (!ok) notFound();
  return { me, t };
}

/** Gemas ya usadas por otros torneos de la temporada en curso (no se repiten por categoría). */
export async function usedGems(exceptId?: string): Promise<{ gem: string; color: string; category: string }[]> {
  const supabase = await supabaseServer();
  const { data: season } = await supabase.from("seasons").select("id").is("closed_at", null).order("id", { ascending: false }).limit(1).maybeSingle();
  let q = supabase.from("tournaments").select("id,category,medal").is("event_badge", null).not("medal", "is", null).neq("status", "cancelled");
  if (season) q = q.eq("season_id", season.id);
  if (exceptId) q = q.neq("id", exceptId);
  const { data } = await q;
  return (data ?? []).flatMap((t) => {
    const m = t.medal as { gem?: string; color?: string } | null;
    return m?.gem && m.color ? [{ gem: m.gem, color: m.color, category: t.category as string }] : [];
  });
}
