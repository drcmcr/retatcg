import { Empty } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { declaresByPick, describeRestrictions } from "@/lib/restrictions";
import { requireTournamentStaff } from "@/lib/staff";
import { loadRegs, regName } from "@/lib/tournament";
import { supabaseServer } from "@/lib/supabase/server";
import { DeckReview } from "./DeckReview";

export const metadata = { title: "Revisar mazos" };

export default async function Mazos({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ estado?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { t } = await requireTournamentStaff(id);
  const estado = ["unreviewed", "approved", "infraction"].includes(sp.estado ?? "") ? sp.estado! : "unreviewed";
  const supabase = await supabaseServer();
  const [{ data }, regs] = await Promise.all([
    supabase.from("deck_declarations").select("*").eq("tournament_id", t.id).eq("status", estado).order("created_at"),
    loadRegs(t.id),
  ]);
  const byId = new Map(regs.map((r) => [r.id, r]));
  const list = await Promise.all((data ?? []).map(async (d) => {
    const { data: u } = d.screenshot ? await supabase.storage.from("capturas").createSignedUrl(d.screenshot, 900) : { data: null };
    return { id: d.id as string, player: regName(byId.get(d.registration_id)), archetype: d.archetype as string, round: d.round as number, url: u?.signedUrl ?? null, picked: !d.screenshot, note: d.note as string | null };
  }));
  // Con lista cerrada no hay nada que revisar: se muestra qué mazos eligieron para la próxima ronda.
  const pick = declaresByPick(t.restrictions);
  const nextRound = t.status === "running" ? t.current_round + 1 : 1;
  const { data: picks } = pick
    ? await supabase.from("deck_declarations").select("archetype").eq("tournament_id", t.id).eq("round", t.status === "running" ? t.current_round : 1)
    : { data: null };
  const meta = new Map<string, number>();
  for (const p of picks ?? []) meta.set(p.archetype, (meta.get(p.archetype) ?? 0) + 1);
  return (
    <>
      <div className="row between wrap">
        <h1 className="t1">Revisar mazos</h1>
        <div className="chips">
          {[["unreviewed", "Sin revisar"], ["approved", "Aprobados"], ["infraction", "Infracción"]].map(([k, l]) => (
            <a key={k} href={`?estado=${k}`} className="chip" aria-current={estado === k ? "page" : undefined}>{l}</a>
          ))}
        </div>
      </div>
      {pick && (
        <div className="panel n4 col" style={{ gap: 8 }}>
          <span className="hint"><Icon name="info" size={15} />Este torneo tiene lista cerrada de mazos: cada jugador elige el suyo con un botón y queda aprobado solo. No hace falta revisar capturas.</span>
          <span className="lbl">{t.status === "running" ? `Mazos de la ronda ${t.current_round}` : "Mazos para la ronda 1"} · {picks?.length ?? 0} declarados</span>
          {meta.size > 0 && (
            <ul className="col" style={{ gap: 4, margin: 0, paddingLeft: 18 }}>
              {[...meta].sort((a, b) => b[1] - a[1]).map(([a, n]) => <li key={a} className="sm">{a}: {n}</li>)}
            </ul>
          )}
          {t.status === "running" && <span className="xs">Para la ronda {nextRound} los jugadores declaran desde su pantalla del torneo.</span>}
        </div>
      )}
      {list.length === 0 ? <Empty icon="img" title="Nada por revisar aquí" /> : <DeckReview decks={list} rules={["20 cartas, máximo 2 copias por nombre", ...describeRestrictions(t.restrictions)]} />}
    </>
  );
}
