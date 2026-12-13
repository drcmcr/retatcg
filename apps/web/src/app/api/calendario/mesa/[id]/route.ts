import { buildCalendar, matchEvent } from "@reta/torneo";
import { siteOrigin } from "@/lib/share";
import { supabaseServer } from "@/lib/supabase/server";

// Evento de calendario (.ics) de mi partida. Solo para quien juega esa mesa (con sesión iniciada).
// Mismo UID que la invitación por correo: si ya la agregó, el calendario la actualiza en vez de duplicarla.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response("Inicia sesión para descargar tu partida.", { status: 401 });
  const { data: m } = await supabase.from("matches").select("id,table_no,scheduled_at,cal_seq,a,b,round_id,tournament_id").eq("id", id).maybeSingle();
  if (!m?.scheduled_at || !m.b) return new Response("Esta mesa todavía no tiene hora.", { status: 404 });
  const [{ data: regs }, { data: r }, { data: t }] = await Promise.all([
    supabase.from("registrations").select("id,user_id,guest_name,profile:profiles(username)").in("id", [m.a, m.b]),
    supabase.from("rounds").select("number,stage,best_of").eq("id", m.round_id).maybeSingle(),
    supabase.from("tournaments").select("name").eq("id", m.tournament_id).maybeSingle(),
  ]);
  const mine = regs?.find((x) => x.user_id === user.id);
  if (!mine || !r || !t) return new Response("Esta no es tu mesa.", { status: 404 });
  const rival = regs?.find((x) => x.id !== mine.id);
  const rivalName = (rival?.profile as { username?: string } | null)?.username ?? rival?.guest_name ?? "tu rival";
  const ev = matchEvent({
    id: m.id, sequence: m.cal_seq ?? 0, start: new Date(m.scheduled_at).getTime(), bestOf: r.best_of, tournament: t.name,
    table: m.table_no, round: r.number, stage: r.stage === "top" ? "top" : "swiss", rival: rivalName, siteUrl: await siteOrigin(),
  });
  return new Response(buildCalendar(ev, { method: "PUBLISH", stamp: Date.now() }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="partida-mesa-${m.table_no}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
