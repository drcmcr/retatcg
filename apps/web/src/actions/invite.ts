"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { normalizeInviteCode } from "@reta/torneo";
import { INVITE_COOKIE, inviteOwner } from "@/lib/invite";
import { callRpc, type ActionResult } from "@/lib/server-action";

/** Poner el código de quien me invitó. */
export async function claimReferral(code: string): Promise<ActionResult<string>> {
  const r = await callRpc<string>("claim_referral", { p_code: code });
  if (r.ok) {
    (await cookies()).delete(INVITE_COOKIE);
    revalidatePath("/invitar");
  }
  return r;
}

/** ¿De quién es este código? (para mostrar "Te invitó X" mientras se escribe). */
export async function checkInvite(code: string): Promise<string | null> {
  return inviteOwner(normalizeInviteCode(code));
}
