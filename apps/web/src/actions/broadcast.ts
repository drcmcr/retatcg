"use server";
import { revalidatePath } from "next/cache";
import { callRpc, type ActionResult } from "@/lib/server-action";

/** Avisar a todos (solo superadmin, una vez por torneo): aviso en la app y correo a quien no se dio de baja. */
export async function broadcastTournament(id: string): Promise<ActionResult<{ notified: number; emailed: number }>> {
  const r = await callRpc<{ notified: number; emailed: number }>("broadcast_tournament", { p_tournament: id });
  if (r.ok) revalidatePath(`/staff/torneo/${id}`);
  return r;
}
