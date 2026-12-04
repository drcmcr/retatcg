import { effectiveDeckPolicy } from "@/lib/rules";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/Icon";
import { TopBar } from "@/components/ui";
import { requireMe } from "@/lib/auth";
import { ARCH_RULE, allowedArchetypes, declaresByPick, describeRestrictions } from "@/lib/restrictions";
import { loadTournamentByCode } from "@/lib/tournament";
import { supabaseServer } from "@/lib/supabase/server";
import { DeckForm, DeckPick } from "./DeckForm";

export const metadata = { title: "Declarar mazo" };

export default async function Mazo({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const me = await requireMe(`/torneo/${code}/mazo`);
  const t = await loadTournamentByCode(code);
  if (!t) notFound();
  const rules = describeRestrictions(t.restrictions).filter((r) => !r.startsWith(ARCH_RULE));
  const list = allowedArchetypes(t.restrictions);
  const policy = effectiveDeckPolicy(t);
  if (policy === "libre") redirect(`/torneo/${t.code}`);
  const round = policy === "fijo" ? 0 : t.status === "running" ? t.current_round + 1 : 1;
  const supabase = await supabaseServer();
  const { data: reg } = await supabase.from("registrations").select("id").eq("tournament_id", t.id).eq("user_id", me.id).maybeSingle();
  const { data: prev } = reg
    ? await supabase.from("deck_declarations").select("archetype,round,status,note").eq("registration_id", reg.id).order("round", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  return (
    <main className="screen">
      <TopBar title="Declarar mazo" back={`/torneo/${t.code}`} />
      <span className="sm">{policy === "fijo" ? "Mazo fijo: el mismo para todo el torneo." : `Para la ronda ${round}: declara antes de que salga el emparejamiento.`} Solo lo ve el staff.</span>
      {prev && prev.round === round && declaresByPick(t.restrictions) && (
        <div className="banner ok n4" role="status"><Icon name="check" size={18} />Ya declaraste {prev.archetype}{policy === "fijo" ? "" : ` para la ronda ${round}`}. Si cambias de mazo, elige otro.</div>
      )}
      {prev?.status === "infraction" && (
        <div className="banner err n4" role="alert">El staff marcó tu mazo anterior: {prev.note ?? "no cumple las reglas"}. Declara uno corregido.</div>
      )}
      {declaresByPick(t.restrictions)
        ? <DeckPick tournamentId={t.id} round={round} list={list} rules={rules} initialArchetype={prev?.archetype ?? ""} code={t.code} fixed={policy === "fijo"} />
        : <DeckForm tournamentId={t.id} userId={me.id} round={round} rules={rules} list={list} initialArchetype={prev?.archetype ?? ""} code={t.code} />}
    </main>
  );
}
