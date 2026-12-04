import { redirect } from "next/navigation";
import { requireStaffArea } from "@/lib/staff";
import { signPrizeImages } from "@/lib/prize-images";
import { supabaseServer } from "@/lib/supabase/server";
import type { T } from "@/lib/tournament";
import { formFromTournament } from "@/lib/tournament-form";
import { TournamentForm } from "../TournamentForm";

export const metadata = { title: "Crear torneo" };

export default async function Crear() {
  const me = await requireStaffArea();
  if (!me.isOrganizer) redirect("/staff");
  // Plantillas: los últimos torneos que organizó, para copiar su configuración.
  const supabase = await supabaseServer();
  const { data } = await supabase.from("tournaments").select("*").eq("organizer_id", me.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(8);
  const templates = ((data ?? []) as T[]).map((t) => ({
    id: t.id,
    label: `${t.name} · ${new Date(t.starts_at).toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "America/Mexico_City" })}`,
    value: formFromTournament(t, true),
  }));
  const { data: used } = await supabase.from("tournaments").select("id,event_badge").not("event_badge", "is", null).neq("status", "cancelled");
  const takenDesigns = (used ?? []).map((x) => (x.event_badge as { design?: string } | null)?.design).filter(Boolean) as string[];
  return (
    <>
      <h1 className="t1">Crear torneo</h1>
      <TournamentForm superadmin={me.isSuperadmin} templates={templates} userId={me.id} takenDesigns={takenDesigns} imageUrls={await signPrizeImages(supabase, templates.flatMap((x) => x.value.prize_list), true)} />
    </>
  );
}
