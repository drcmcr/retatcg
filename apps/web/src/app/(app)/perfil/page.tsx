import Link from "@/components/Link";
import { HunterCard } from "@/components/HunterCard";
import { Icon } from "@/components/Icon";
import { MedalArt, MedalCell } from "@/components/MedalArt";
import { NextGoal } from "@/components/NextGoal";
import { Stat } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { ordinal } from "@/lib/format";
import { tierText } from "@/lib/medal-types";
import { cardMedals, userMedals } from "@/lib/medals";
import { history, leaderboardPosition } from "@/lib/profile";

export const metadata = { title: "Mi perfil" };

export default async function Perfil() {
  const me = await requireMe("/perfil");
  const [h, pos, medals] = await Promise.all([history(me.id, 200), me.season ? leaderboardPosition(me.id, me.season.id, me.pr) : Promise.resolve(undefined), userMedals(me.id)]);
  const cm = cardMedals(medals, { title_medal_id: me.titleMedalId, title_medal: me.titleMedal, title_form: me.titleForm, showcase: me.showcase });
  const w = h.reduce((s, r) => s + r.wins, 0), l = h.reduce((s, r) => s + r.losses, 0), d = h.reduce((s, r) => s + r.draws, 0);
  const played = w + l + d;
  const torneo = medals.filter((m) => m.kind === "torneo");
  const byTournament = new Map(torneo.map((m) => [m.tournament_id, m]));
  return (
    <main className="screen">
      <div className="tb">
        <h1>Perfil</h1>
        <Link href="/perfil/compartir" className="ib" aria-label="Compartir mi tarjeta"><Icon name="share" /></Link>
        <Link href="/ajustes" className="ib" aria-label="Ajustes"><Icon name="gear" /></Link>
      </div>
      {me.deletingAt && <Link href="/ajustes/privacidad" className="banner err n4">Tu cuenta se borrará pronto. Toca para cancelar.</Link>}
      <HunterCard d={{ userId: me.id, username: me.username, pr: me.pr, season: me.season?.id, leaderboardPosition: pos, title: cm.title, showcase: cm.showcase }} />
      {medals.length > 0 && <Link href="/perfil/medallas" className="xs" style={{ alignSelf: "flex-end", marginTop: -6 }}>Cambiar vitrina</Link>}
      <div className="row" style={{ gap: 8 }}>
        <Stat value={h.length} label="Torneos" />
        <Stat value={torneo.filter((m) => m.tier === "campeon").length} label="Campeón" tone="lime" />
        <Stat value={torneo.filter((m) => m.tier === "top").length} label="Top" />
        <Stat value={played ? `${Math.round((w / played) * 100)} %` : "—"} label="Victorias" />
      </div>
      <NextGoal pr={me.pr} rankIndex={me.highestRank} seasonId={me.season?.id ?? null} medals={medals} />
      <section className="col" style={{ gap: 8 }} aria-label="Colección">
        <div className="row between"><span className="lbl" style={{ fontSize: 16 }}>Colección · {medals.length}</span>{medals.length > 0 && <Link href="/perfil/medallas" className="sm">Ver todas</Link>}</div>
        {medals.length ? (
          <div className="medal-grid">{medals.slice(0, 6).map((m) => <MedalCell key={m.id} m={m} />)}</div>
        ) : (
          <div className="box n4 sm">Cada torneo que terminas te da su medalla. Juega tu primero y empieza tu colección.</div>
        )}
      </section>
      {h.length > 0 && (
        <section className="col" style={{ gap: 8 }} aria-label="Historial">
          <div className="row between"><span className="lbl" style={{ fontSize: 16 }}>Historial</span><Link href="/perfil/historial" className="sm">Ver todo</Link></div>
          <div className="list">
            {h.slice(0, 3).map((r) => {
              const m = byTournament.get(r.tournament_id);
              return (
                <Link key={r.tournament_id} href={m ? `/medalla/${m.id}` : `/torneo/${r.code}?pestana=tabla`} className="li n4">
                  {m ? <MedalArt spec={m.spec} size={32} /> : <span className="px20" style={{ width: 32, fontSize: 20 }}>{ordinal(r.placement)}</span>}
                  <span className="grow"><span className="ttl">{r.name}</span><span className="xs">{ordinal(r.placement)} de {r.players}{m ? ` · ${tierText(m)}` : ""}</span></span>
                  <b className="mono" style={{ color: r.pr_delta > 0 ? "var(--ok)" : r.pr_delta < 0 ? "var(--err)" : "var(--ink-2)" }}>{r.pr_delta > 0 ? "+" : ""}{r.pr_delta}</b>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      <Link href="/invitar" className="li n4" style={{ boxShadow: "inset 3px 0 0 var(--lime)" }}>
        <span className="avatar n4" style={{ background: "var(--lime)", color: "var(--bg)" }}><Icon name="users" /></span>
        <span className="grow"><span className="ttl">Invita amigos</span><span className="xs">Gana la medalla Reclutador e inscríbete antes en torneos</span></span>
        <Icon name="right" size={20} />
      </Link>
      {(me.isOrganizer || me.roles.length > 0) && (
        <Link href="/staff" className="btn v n4"><Icon name="shield" size={20} />Panel del staff</Link>
      )}
      <div className="list">
        {[["/perfil/titulos", "flag", "Títulos", "Elige el que muestras"], ["/perfil/rangos", "chart", "Rangos y temporada", pos ? `#${pos} en el ranking` : ""],
          ["/perfil/estadisticas", "chart", "Estadísticas", ""], ["/perfil/editar", "edit", "Editar perfil", ""], ["/guia", "doc", "Guía de Reta", "Cómo funciona todo"]].map(([href, ic, lb, sub]) => (
          <Link key={href} href={href!} className="li n4">
            <span className="avatar n4" style={{ background: "var(--card)" }}><Icon name={ic as "star"} /></span>
            <span className="grow"><span className="ttl">{lb}</span>{sub && <span className="xs">{sub}</span>}</span>
            <Icon name="right" size={20} />
          </Link>
        ))}
      </div>
    </main>
  );
}
