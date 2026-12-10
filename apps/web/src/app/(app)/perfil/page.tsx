import Link from "@/components/Link";
import { HunterSummary } from "@/components/HunterCard";
import { Icon } from "@/components/Icon";
import { MedalArt, MedalCell } from "@/components/MedalArt";
import { GoalBody, nextGoal } from "@/components/NextGoal";
import { Fold, ProfileCard, Roll } from "@/components/ProfileUI";
import { Stat } from "@/components/ui";
import { Vitrina } from "@/components/Vitrina";
import { requireMe } from "@/lib/auth";
import { fmtNum, ordinal } from "@/lib/format";
import { RANK_FINISH, rankFromPR } from "@/lib/game";
import { tierText } from "@/lib/medal-types";
import { cardMedals, userMedals } from "@/lib/medals";
import { history, leaderboardPosition } from "@/lib/profile";

export const metadata = { title: "Mi perfil" };

export default async function Perfil() {
  const me = await requireMe("/perfil");
  const [h, pos, medals] = await Promise.all([history(me.id, 200), me.season ? leaderboardPosition(me.id, me.season.id, me.pr) : Promise.resolve(undefined), userMedals(me.id)]);
  const cm = cardMedals(medals, { title_medal_id: me.titleMedalId, title_medal: me.titleMedal, title_form: me.titleForm, showcase: me.showcase });
  const goal = await nextGoal({ pr: me.pr, rankIndex: me.highestRank, seasonId: me.season?.id ?? null, medals });
  const w = h.reduce((s, r) => s + r.wins, 0), l = h.reduce((s, r) => s + r.losses, 0), d = h.reduce((s, r) => s + r.draws, 0);
  const played = w + l + d;
  const torneo = medals.filter((m) => m.kind === "torneo");
  const byTournament = new Map(torneo.map((m) => [m.tournament_id, m]));
  const card = { userId: me.id, username: me.username, pr: me.pr, season: me.season?.id, leaderboardPosition: pos, title: cm.title, showcase: cm.showcase };
  const r = rankFromPR(me.pr, pos);
  const best = [...h].sort((a, b) => a.placement - b.placement)[0];
  const last = h[0];
  const latest = medals[0];
  return (
    <main className="screen">
      <div className="tb">
        <h1>Perfil</h1>
        <Link href="/ajustes" className="btn s sm n4" style={{ gap: 6 }}><Icon name="gear" size={20} />Ajustes</Link>
      </div>
      {me.deletingAt && <Link href="/ajustes/privacidad" className="banner err n4">Tu cuenta se borrará pronto. Toca para cancelar.</Link>}
      <ProfileCard
        finish={RANK_FINISH[r.name] ?? "#4A4A56"}
        rank={r.name}
        season={me.season?.id ?? 1}
        editHref="/perfil/personalizar"
        username={me.username}
        summary={<HunterSummary d={card} compact pr={<Roll value={fmtNum(me.pr)} onceKey={`perfil-pr-${me.pr}`} />} />}
        more={
          <>
            {/* Lugar solo con PR: con 0 todos empatan y "#1" sería falso. */}
            <div className="row between sm"><span>Lugar en el ranking</span><span style={{ color: "var(--ink)" }}>{me.pr > 0 && pos ? `#${pos}` : "Sin lugar todavía"}</span></div>
            {best && <div className="row between sm" style={{ gap: 12 }}><span className="nw">Mejor resultado</span><span style={{ color: "var(--ink)", textAlign: "right" }}>{ordinal(best.placement)} de {best.players} · {best.name}</span></div>}
            <Vitrina medals={cm.showcase} addHref="/perfil/personalizar" />
          </>
        }
      />
      <section className="col" style={{ gap: 8 }} aria-label="Estadísticas">
        <div className="row between"><span className="lbl" style={{ fontSize: 16 }}>Estadísticas</span><Link href="/perfil/estadisticas" className="sm" style={{ color: "var(--ink)" }}>Ver todas</Link></div>
        <div className="row" style={{ gap: 8 }}>
          <Stat value={<Roll value={h.length} onceKey="perfil-t" />} label="Torneos" />
          <Stat value={<Roll value={torneo.filter((m) => m.tier === "campeon").length} onceKey="perfil-c" />} label="Campeón" tone="lime" />
          <Stat value={<Roll value={torneo.filter((m) => m.tier === "top").length} onceKey="perfil-top" />} label="Top" />
          <Stat value={played ? <Roll value={`${Math.round((w / played) * 100)} %`} onceKey="perfil-v" /> : "—"} label="Victorias" />
        </div>
      </section>
      <Fold id="meta" defaultOpen lead={<Icon name="flag" />} title={`Próxima meta: ${goal.title}`} sub={goal.short}>
        <GoalBody g={goal} extra={<Link href="/perfil/rangos" className="btn s sm n4">Rangos y temporada</Link>} />
      </Fold>
      <Fold id="coleccion" lead={latest ? <MedalArt spec={latest.spec} size={22} /> : <Icon name="star" />} title={`Colección · ${medals.length} ${medals.length === 1 ? "medalla" : "medallas"}`}
        sub={latest ? `Última: ${latest.name} · ${tierText(latest)}` : "Juega tu primer torneo y empieza tu colección"}>
        {medals.length ? (
          <>
            <div className="medal-grid">{medals.slice(0, 6).map((m) => <MedalCell key={m.id} m={m} />)}</div>
            <Link href="/perfil/medallas" className="sm" style={{ alignSelf: "flex-end", color: "var(--ink)" }}>Ver todas</Link>
          </>
        ) : <span className="sm">Cada torneo que terminas te da su medalla.</span>}
      </Fold>
      <Fold id="historial" lead={<Icon name="trophy" />} title={`Historial · ${h.length} ${h.length === 1 ? "torneo" : "torneos"}`}
        sub={last ? `Último: ${last.name}, ${ordinal(last.placement)} de ${last.players}` : "Aún no juegas torneos"}>
        {h.length ? (
          <>
            <div className="list">
              {h.slice(0, 3).map((x) => {
                const m = byTournament.get(x.tournament_id);
                return (
                  <Link key={x.tournament_id} href={m ? `/medalla/${m.id}` : `/torneo/${x.code}?pestana=tabla`} className="li n4" style={{ background: "var(--card)" }}>
                    {m ? <MedalArt spec={m.spec} size={32} /> : <span className="px20" style={{ width: 32, fontSize: 20 }}>{ordinal(x.placement)}</span>}
                    <span className="grow"><span className="ttl">{x.name}</span><span className="xs">{ordinal(x.placement)} de {x.players}{m ? ` · ${tierText(m)}` : ""}</span></span>
                    <b className="mono" style={{ color: x.pr_delta > 0 ? "var(--ok)" : x.pr_delta < 0 ? "var(--err)" : "var(--ink-2)" }}>{x.pr_delta > 0 ? "+" : ""}{x.pr_delta}</b>
                  </Link>
                );
              })}
            </div>
            <Link href="/perfil/historial" className="sm" style={{ alignSelf: "flex-end", color: "var(--ink)" }}>Ver todo</Link>
          </>
        ) : <span className="sm">Cuando termines un torneo aparece aquí con tu lugar y tu PR.</span>}
      </Fold>
      <Link href="/invitar" className="li n4" style={{ boxShadow: "inset 3px 0 0 var(--lime)" }}>
        <span className="avatar n4" style={{ background: "var(--lime)", color: "var(--bg)" }}><Icon name="users" /></span>
        <span className="grow"><span className="ttl">Invita amigos</span><span className="xs">Gana la medalla Reclutador e inscríbete antes en torneos</span></span>
        <Icon name="right" size={20} />
      </Link>
    </main>
  );
}
