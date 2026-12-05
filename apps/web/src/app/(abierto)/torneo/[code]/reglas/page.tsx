import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { TournamentGuide } from "@/components/TournamentGuide";
import { TopBar } from "@/components/ui";
import { tournamentGuide } from "@/lib/guide";
import { loadRounds, loadTournamentByCode } from "@/lib/tournament";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const t = await loadTournamentByCode(code);
  return { title: t ? `Reglas · ${t.name}` : "Reglas del torneo" };
}

/** Reglas del torneo en su propia página: para compartir el enlace y para abrirlas desde la mesa. */
export default async function Reglas({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ver?: string }> }) {
  const { code } = await params;
  const { ver } = await searchParams;
  const t = await loadTournamentByCode(code);
  if (!t) notFound();
  const { rounds } = await loadRounds(t.id);
  return (
    <main className="screen">
      <TopBar title="Reglas del torneo" back={`/torneo/${t.code}`} />
      <div className="col" style={{ gap: 4 }}>
        <h1 className="t1">{t.name}</h1>
        <span className="sm">Código <b className="mono lime">{t.code}</b></span>
      </div>
      <TournamentGuide guide={tournamentGuide(t, rounds)} open={ver ? [ver] : ["calendario"]} />
      <Link href={`/torneo/${t.code}`} className="btn g">Ver el torneo</Link>
      <p className="xs">Reta es una app independiente, sin afiliación con The Pokémon Company ni Nintendo.</p>
    </main>
  );
}
