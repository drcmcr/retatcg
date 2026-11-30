import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Prize } from "@/lib/game";

/** Enlaces temporales (1 h) para las fotos de los premios. Solo con sesión iniciada: el almacenamiento es privado. */
export async function signPrizeImages(supabase: SupabaseClient, list: Prize[] | null | undefined, signedIn: boolean): Promise<Record<string, string>> {
  const paths = [...new Set((list ?? []).flatMap((p) => p.images ?? []))];
  if (!signedIn || !paths.length) return {};
  const { data } = await supabase.storage.from("premios").createSignedUrls(paths, 3600);
  return Object.fromEntries((data ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as const] : [])));
}
