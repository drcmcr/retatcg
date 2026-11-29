"use server";
import { supabaseServer } from "@/lib/supabase/server";

export async function confirmUnsubscribe(token: string): Promise<{ ok: boolean; error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return { ok: false, error: "El enlace no es válido." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("unsubscribe_email", { p_token: token });
  if (error) return { ok: false, error: "No pudimos darte de baja. Inténtalo de nuevo." };
  return data ? { ok: true } : { ok: false, error: "Este enlace ya no es válido. Puedes apagarlo en Perfil → Ajustes." };
}
