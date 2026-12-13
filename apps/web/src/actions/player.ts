"use server";
import { redirect } from "next/navigation";
import { callRpc, type ActionResult } from "@/lib/server-action";
import { supabaseServer } from "@/lib/supabase/server";

const uuid = /^[0-9a-f-]{36}$/i;
const ok = (id: string) => uuid.test(id);

export async function register(tournamentId: string) {
  if (!ok(tournamentId)) return { ok: false, error: "Torneo no válido." } as ActionResult;
  return callRpc<string>("register", { p_tournament: tournamentId });
}
export async function unregister(tournamentId: string) { return callRpc("unregister", { p_tournament: tournamentId }); }
export async function checkin(tournamentId: string) { return callRpc("checkin", { p_tournament: tournamentId }); }
export async function dropTournament(tournamentId: string) { return callRpc("drop_tournament", { p_tournament: tournamentId }); }
export async function declareDeck(tournamentId: string, round: number, archetype: string, screenshot: string | null) {
  return callRpc("declare_deck", { p_tournament: tournamentId, p_round: round, p_archetype: archetype, p_screenshot: screenshot });
}

/** Unirse por código: TORN-12 o el código del QR. */
export async function findByCode(raw: string): Promise<ActionResult> {
  const code = raw.trim().toUpperCase().replace(/\s+/g, "").replace(/^([A-Z]+)(\d{2})$/, "$1-$2");
  if (!/^[A-Z]{2,8}-\d{2}$/.test(code)) return { ok: false, error: "El código tiene letras, guion y dos números. Ejemplo: NOCT-12." };
  const supabase = await supabaseServer();
  const { data } = await supabase.from("tournaments").select("code").eq("code", code).maybeSingle();
  if (!data) return { ok: false, error: "No encontramos un torneo con ese código." };
  redirect(`/torneo/${data.code}`);
}
export async function claimInvite(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return { ok: false, error: "Esta invitación no existe. Revisa el enlace." } as ActionResult<string>;
  return callRpc<string>("claim_invite", { p_token: token });
}

/** Errores del navegador que no llegan al servidor (p. ej. la captura no se pudo leer): quedan en los logs de Vercel. */
export async function reportClientError(where: string, detail: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  console.error(`[cliente:${where.slice(0, 20)}] usuario=${data.user?.id ?? "anónimo"} ${detail.slice(0, 500)}`);
}
export async function setTournamentAvailability(tournamentId: string, slots: string[]) {
  return callRpc<number>("set_tournament_availability", { p_tournament: tournamentId, p_slots: slots });
}
