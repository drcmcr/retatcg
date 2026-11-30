import Link from "@/components/Link";
import { LiveRefresh } from "@/components/client";
import { Icon } from "@/components/Icon";
import { PrizePhotos } from "@/components/Prizes";
import { Empty, Status, TopBar } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { fmtDateTime, ordinal } from "@/lib/format";
import type { Prize } from "@/lib/game";
import { signPrizeImages } from "@/lib/prize-images";
import { awardLabel, awardState, deadline, type Award } from "@/lib/prizes";
import { supabaseServer } from "@/lib/supabase/server";
import { PrizeActions } from "./PrizeActions";

export const metadata = { title: "Mis premios" };

type Row = Award & { tournament: { name: string; code: string; prize_hours: number; prizes: string | null; prize_list: Prize[] } | null };

export default async function Premios() {
  const me = await requireMe("/premios");
  const supabase = await supabaseServer();
  const { data } = await supabase.from("prize_awards")
    .select("*,tournament:tournaments(name,code,prize_hours,prizes,prize_list)").eq("user_id", me.id).order("created_at", { ascending: false });
  const rows = (data ?? []) as unknown as Row[];
  // Fotos del premio que ganó cada quien (p. ej. la captura de las cartas a elegir).
  const photosOf = (a: Row) => a.tournament?.prize_list?.[a.prize_idx]?.images ?? [];
  const urls = await signPrizeImages(supabase, rows.map((a) => ({ place: "", kind: "", detail: "", images: photosOf(a) })), true);
  return (
    <main className="screen">
      <LiveRefresh channel={`premios-${me.id}`} watch={[{ table: "prize_awards", filter: `user_id=eq.${me.id}` }]} />
      <TopBar title="Mis premios" back="/inicio" />
      {!rows.length && <Empty icon="gift" title="Todavía no tienes premios">Cuando ganes un premio en un torneo, aquí lo eliges y sigues su entrega.</Empty>}
      {rows.map((a) => {
        const st = awardState(a);
        const t = a.tournament;
        const due = deadline(a, t?.prize_hours ?? 48);
        const chooseUntil = new Date(new Date(a.created_at).getTime() + 24 * 3_600_000);
        return (
          <section key={a.id} className="box n4 col" style={{ gap: 10 }}>
            <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="xs">{t ? <Link href={`/torneo/${t.code}`}>{t.name}</Link> : "Torneo"} · {ordinal(a.placement)} lugar</span>
              <Status tone={st.tone} icon={st.icon}>{st.label}</Status>
            </div>
            <b style={{ fontSize: 18 }}>{awardLabel(a)}</b>
            <PrizePhotos paths={photosOf(a)} urls={urls} label={awardLabel(a)} />
            {!a.delivered_at && !a.overdue_at && <span className="sm">Entrega a más tardar el {fmtDateTime(due.toISOString())}.{t?.prizes ? ` ${t.prizes}` : ""}</span>}
            {a.choice_mode !== "none" && !a.chosen_at && <span className="sm"><Icon name="clock" size={15} /> Elige antes del {fmtDateTime(chooseUntil.toISOString())}; después elige el organizador.</span>}
            {a.sent_at && !a.delivered_at && <span className="sm">{a.kind === "carta" ? "Acepta en Pocket la solicitud de amistad del organizador para recibirlo." : "El organizador te contactará por el canal del torneo. Nunca te pedirá NIP, contraseñas ni códigos."}</span>}
            <PrizeActions award={{ id: a.id, mode: a.choice_mode, options: a.options, chosen: !!a.chosen_at, delivered: !!a.delivered_at, received: !!a.received_at, overdue: !!a.overdue_at, problem: !!a.problem_at }} />
            {a.case_id && <Link href={`/caso/${a.case_id}`} className="btn g sm"><Icon name="flag" size={18} />Ver el caso #{a.case_id}</Link>}
          </section>
        );
      })}
      <p className="xs">Los premios los entrega el organizador del torneo. Reta no participa en su entrega ni maneja dinero.</p>
    </main>
  );
}
