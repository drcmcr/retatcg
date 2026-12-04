import "server-only";
import { cookies } from "next/headers";
import { normalizeInviteCode } from "@reta/torneo";
import { supabaseServer } from "@/lib/supabase/server";

/** Código de quien invitó, guardado al abrir su enlace /r/<código> hasta que la persona crea su cuenta. */
export const INVITE_COOKIE = "reta_invita";

export async function readInviteCookie(): Promise<string | null> {
  return normalizeInviteCode((await cookies()).get(INVITE_COOKIE)?.value);
}

/** Usuario dueño del código (para "Te invitó X"). */
export async function inviteOwner(code: string | null): Promise<string | null> {
  if (!code) return null;
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("invite_owner", { p_code: code });
  return (data as string | null) ?? null;
}

/** Enlace para compartir. */
export function inviteUrl(origin: string, code: string) {
  return `${origin.replace(/\/$/, "")}/r/${code}`;
}
