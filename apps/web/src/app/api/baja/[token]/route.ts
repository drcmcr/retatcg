import { supabaseServer } from "@/lib/supabase/server";

/** Baja en un toque (List-Unsubscribe-Post): Gmail y Apple Mail mandan un POST aquí sin abrir nada. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response(null, { status: 400 });
  const supabase = await supabaseServer();
  await supabase.rpc("unsubscribe_email", { p_token: token });
  return new Response(null, { status: 200 });
}
