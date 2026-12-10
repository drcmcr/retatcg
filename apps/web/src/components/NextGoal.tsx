import "server-only";
import type { ReactNode } from "react";
import Link from "@/components/Link";
import { countTopMedals, FINAL_INVITE, PR_PER_RANK, RANKS, type EarnedMedal } from "@reta/torneo";
import { Prog } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import type { UserMedal } from "@/lib/medal-types";
import { supabaseServer } from "@/lib/supabase/server";

export type Goal = { title: string; sub: string; short: string; bars: { label: string; value: string; filled: number }[]; href: string; cta: string; meets: boolean };

/** Próxima meta: el torneo con requisitos más cercano, o la Final de Temporada, y lo que falta para entrar. */
export async function nextGoal({ pr, rankIndex, seasonId, medals }: { pr: number; rankIndex: number; seasonId: number | null; medals: UserMedal[] }): Promise<Goal> {
  const supabase = await supabaseServer();
  const { data: t } = await supabase.from("tournaments").select("id,code,name,starts_at,min_rank,req_medals,req_medals_category")
    .eq("status", "registration").gt("starts_at", new Date().toISOString()).or("min_rank.gt.0,req_medals.gt.0")
    .order("starts_at").limit(1).maybeSingle();
  const seasonMedals: EarnedMedal[] = medals.filter((m) => m.season_id === seasonId).map((m) => ({ kind: m.kind, tier: m.tier, category: m.spec.category }));
  type Bar = Goal["bars"][number];
  let title: string, sub: string, bars: Bar[], href: string, cta: string, meets: boolean;
  const shorts: string[] = [];
  const rankBar = (need: number): Bar => {
    const needPr = need * PR_PER_RANK;
    shorts.push(pr >= needPr ? `rango ${RANKS[need]} listo` : `${needPr - pr} PR`);
    return { label: `Rango ${RANKS[need]}`, value: pr >= needPr ? "Listo" : `${needPr - pr} PR`, filled: Math.min(20, Math.round((pr / needPr) * 20)) };
  };
  const medalBar = (count: number, have: number, cat: string): Bar => {
    shorts.push(`${Math.min(have, count)} de ${count} medallas Top`);
    return {
    label: `${count} ${count === 1 ? "medalla Top" : "medallas Top"} de ${cat === "comunitario" ? "comunitarios" : cat === "clasificatorio" ? "clasificatorios" : cat === "mayor" ? "mayores" : "cualquier torneo"}${cat !== "mayor" && cat !== "casual" ? " o más" : ""}`,
    value: `${Math.min(have, count)} de ${count}`, filled: Math.min(20, Math.round((have / count) * 20)),
    };
  };
  if (t) {
    const { data: p } = await supabase.rpc("my_requirement_progress", { p_tournament: t.id });
    const have = (p as { top_medals?: number } | null)?.top_medals ?? 0;
    bars = [...(t.min_rank > 0 ? [rankBar(t.min_rank)] : []), ...(t.req_medals ? [medalBar(t.req_medals, have, t.req_medals_category)] : [])];
    meets = !!(p as { meets?: boolean } | null)?.meets;
    title = t.name; sub = `${fmtDateTime(t.starts_at)} · ${meets ? "Ya puedes entrar" : bars.length > 1 ? "Entras con una de estas dos:" : "Para entrar:"}`;
    href = `/torneo/${t.code}`; cta = meets ? "Inscribirme" : "Ver torneo";
  } else {
    const have = countTopMedals(seasonMedals, FINAL_INVITE.medals!.minCategory);
    bars = [rankBar(FINAL_INVITE.minRank!), medalBar(FINAL_INVITE.medals!.count, have, FINAL_INVITE.medals!.minCategory)];
    meets = rankIndex >= FINAL_INVITE.minRank! || have >= FINAL_INVITE.medals!.count;
    title = "Final de Temporada"; sub = meets ? "Ya tienes tu invitación." : "Entras con una de estas dos:";
    href = "/torneos"; cta = "Ver torneos abiertos";
  }
  // Resumen para el panel cerrado: lo más cercano primero ("1 de 6 medallas Top · o 1200 PR").
  const short = meets ? "Ya puedes entrar" : [...shorts].reverse().join(" · o ");
  return { title, sub, short, bars, href, cta, meets };
}

/** Lo que muestra el panel de Próxima meta al abrirlo: barras de avance y el botón. */
export function GoalBody({ g, extra }: { g: Goal; extra?: ReactNode }) {
  return (
    <div className="col" style={{ gap: 10 }}>
      <span className="xs">{g.sub}</span>
      {g.bars.map((b) => (
        <div key={b.label} className="col" style={{ gap: 4 }}>
          <div className="row between sm"><span>{b.label}</span><span className="mono">{b.value}</span></div>
          <Prog filled={b.filled} />
        </div>
      ))}
      <div className="row wrap" style={{ gap: 8 }}>
        <Link href={g.href} className={`btn ${g.meets ? "p" : "g"} sm n4`}>{g.cta}</Link>
        {extra}
      </div>
    </div>
  );
}
