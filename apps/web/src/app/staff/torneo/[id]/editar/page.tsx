import { redirect } from "next/navigation";
import { requireTournamentStaff } from "@/lib/staff";
import { formFromTournament } from "@/lib/tournament-form";
import { TournamentForm } from "../../../TournamentForm";

export const metadata = { title: "Editar torneo" };

export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { me, t } = await requireTournamentStaff(id);
  if (!["draft", "pending_approval", "registration"].includes(t.status)) redirect(`/staff/torneo/${id}`);
  return (
    <>
      <h1 className="t1">Editar torneo</h1>
      <p className="sm">{t.status === "registration" ? "Con la inscripción abierta ya no cambian categoría, formato ni reglas de mazo. Toca la sección que quieras cambiar." : "Toca la sección que quieras cambiar."}</p>
      <TournamentForm initial={formFromTournament(t)} id={id} locked={t.status === "registration"} superadmin={me.isSuperadmin} />
    </>
  );
}
