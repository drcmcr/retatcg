"use client";
import { useState } from "react";
import { MedalCell } from "@/components/MedalArt";
import type { UserMedal } from "@/lib/medal-types";

const TABS = [["todas", "Todas"], ["campeon", "Campeón"], ["top", "Top"], ["participante", "Participante"]] as const;

/** Colección por temporada con filtro por lugar. */
export function Collection({ medals, seasons }: { medals: UserMedal[]; seasons: { id: number; name: string }[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("todas");
  const list = tab === "todas" ? medals : medals.filter((m) => m.tier === tab);
  const groups = new Map<string, UserMedal[]>();
  for (const m of list) {
    const k = m.season_id ? seasons.find((s) => s.id === m.season_id)?.name ?? `Temporada ${m.season_id}` : "Comunidad";
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return (
    <section className="col" style={{ gap: 10 }} aria-label="Colección">
      <div className="row between"><span className="lbl" style={{ fontSize: 16 }}>Colección · {medals.length}</span></div>
      <div role="tablist" aria-label="Filtrar por lugar" className="row wrap" style={{ gap: 6 }}>
        {TABS.map(([k, lb]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`btn sm ${tab === k ? "p" : "g"}`} onClick={() => setTab(k)}>{lb}</button>
        ))}
      </div>
      {list.length === 0 && <div className="box n4 sm">{medals.length ? "No tienes medallas de este lugar todavía." : "Cada torneo que terminas te da su medalla."}</div>}
      {[...groups].map(([name, ms]) => (
        <div key={name} className="col" style={{ gap: 6 }}>
          <span className="xs">{name} · {ms.length} {ms.length === 1 ? "medalla" : "medallas"}</span>
          <div className="medal-grid">{ms.map((m) => <MedalCell key={m.id} m={m} />)}</div>
        </div>
      ))}
    </section>
  );
}
