import { redirect } from "next/navigation";
import { requireTournamentStaff, usedGems } from "@/lib/staff";
import { signPrizeImages } from "@/lib/prize-images";
import { supabaseServer } from "@/lib/supabase/server";
import { formFromTournament } from "@/lib/tournament-form";
import { TournamentForm } from "../../../TournamentForm";

export const metadata = { title: "Editar torneo" };

export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, t } = await requireTournamentStaff(id);
  if (!["draft", "pending_approval", "registration"].includes(t.status)) redirect(`/staff/torneo/${id}`);
  // Las reglas de mazo se pueden ajustar con la inscripción abierta hasta que alguien registra mazo.
  const { count: decks } = await (await supabaseServer()).from("deck_declarations").select("id", { count: "exact", head: true }).eq("tournament_id", id);
  const decksLocked = t.status === "registration" && (decks ?? 0) > 0;
  const gems = await usedGems(id);
  return (
    <>
      <h1 className="t1">Editar torneo</h1>
      <p className="sm">{t.status === "registration" ? "Con la inscripción abierta ya no cambian categoría, formato ni reglas de mazo. Toca la sección que quieras cambiar." : "Toca la sección que quieras cambiar."}</p>
      <TournamentForm initial={formFromTournament(t)} id={id} locked={t.status === "registration"} decksLocked={decksLocked} superadmin={me.isSuperadmin} userId={me.id} usedGems={gems} imageUrls={await signPrizeImages(await supabaseServer(), t.prize_list, true)} />
    </>
  );
}
