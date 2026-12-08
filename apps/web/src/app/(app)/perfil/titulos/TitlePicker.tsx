"use client";
import Link from "@/components/Link";
import { MEDAL_TITLES, type MedalSpec } from "@reta/torneo";
import { setTitle, setTitleMedal } from "@/actions/profile";
import { useAction } from "@/components/client";
import { Medal } from "@/components/Medal";
import { MedalArt } from "@/components/MedalArt";
import { MEDAL_INFO, MEDALS, type MedalCode } from "@/lib/game";
import { titleFromMedal, type UserMedal } from "@/lib/medal-types";

type Current = { medalId: string | null; legacy: string | null; form: string; text: string | null; spec: MedalSpec | null };

/** Títulos: los de medallas de campeón y top, y los del sistema anterior que ya tenías. */
export function TitlePicker({ medals, legacy, current, username }: { medals: UserMedal[]; legacy: string[]; current: Current; username: string }) {
  const { run, pending } = useAction();
  const legacyOwned = MEDALS.filter((m) => legacy.includes(m));
  return (
    <>
      <div className="box n4 col" style={{ gap: 6 }}>
        <span className="xs">Así se ve en tu tarjeta</span>
        <b style={{ fontSize: 20 }}>{username}</b>
        {current.text ? (
          <span className="row" style={{ gap: 6 }}>
            {current.spec ? <MedalArt spec={current.spec} size={20} /> : current.legacy ? <Medal code={current.legacy as MedalCode} size={22} /> : null}
            <span className="px lime" style={{ fontSize: 20 }}>{current.text}</span>
          </span>
        ) : <span className="xs">Sin título</span>}
        <div className="row" style={{ gap: 8 }}>
          <Link href="/perfil/compartir" className="btn p sm">Compartir tarjeta</Link>
          {current.text && (
            <button className="btn g sm" disabled={pending}
              onClick={() => run(async () => { const a = await setTitleMedal(null); return a.ok ? setTitle(null) : a; }, { ok: "Sin título." })}>Sin título</button>
          )}
        </div>
      </div>
      <span className="lbl" style={{ fontSize: 16 }}>De tus medallas</span>
      {medals.length === 0 && <div className="box n4 sm">Quedar campeón o en el top de un torneo te da un título con su nombre, como &quot;Campeón · Copa Pioneros&quot;.</div>}
      <div className="list">
        {medals.map((m) => {
          const inUse = current.medalId === m.id;
          return (
            <div key={m.id} className="box n4 col" style={{ gap: 8, boxShadow: inUse ? "inset 0 0 0 2px var(--lime)" : undefined }}>
              <div className="row">
                <MedalArt spec={m.spec} size={36} />
                <div className="grow col" style={{ gap: 0 }}><b className="px" style={{ fontSize: 20 }}>{titleFromMedal(m, "a")}</b>{m.tier === "campeon" && <span className="xs">También como &ldquo;{titleFromMedal(m, "b")}&rdquo;</span>}</div>
                {inUse && <span className="px lime" style={{ fontSize: 16 }}>En uso</span>}
              </div>
              {m.tier === "campeon" ? (
                <div className="row" style={{ gap: 8 }}>
                  {(["a", "b"] as const).map((f) => {
                    const on = inUse && current.form === f;
                    return <button key={f} className={`btn sm ${on ? "p" : "g"}`} style={{ flex: 1 }} disabled={pending || on} onClick={() => run(() => setTitleMedal(m.id, f), { ok: "Título actualizado." })}>{f === "a" ? "Campeón" : "Campeona"}</button>;
                  })}
                </div>
              ) : !inUse && <button className="btn g sm" disabled={pending} onClick={() => run(() => setTitleMedal(m.id, "a"), { ok: "Título actualizado." })}>Usar</button>}
            </div>
          );
        })}
      </div>
      {legacyOwned.length > 0 && (
        <>
          <span className="lbl" style={{ fontSize: 16 }}>Del sistema anterior</span>
          <div className="list">
            {legacyOwned.map((m) => {
              const info = MEDAL_TITLES[m];
              const inUse = !current.medalId && current.legacy === m;
              return (
                <div key={m} className="box n4 col" style={{ gap: 8, boxShadow: inUse ? "inset 0 0 0 2px var(--lime)" : undefined }}>
                  <div className="row">
                    <Medal code={m} size={36} />
                    <div className="grow col" style={{ gap: 0 }}><b className="px" style={{ fontSize: 20 }}>{info.forms.join(" / ")}</b><span className="xs">Medalla {MEDAL_INFO[m].name}</span></div>
                    {inUse && <span className="px lime" style={{ fontSize: 16 }}>En uso</span>}
                  </div>
                  {info.forms.length === 2 ? (
                    <div className="row" style={{ gap: 8 }}>
                      {info.forms.map((f, i) => {
                        const code = i === 0 ? "a" : "b";
                        const on = inUse && current.form === code;
                        return <button key={f} className={`btn sm ${on ? "p" : "g"}`} style={{ flex: 1 }} disabled={pending || on} onClick={() => run(() => setTitle(m, code), { ok: `Ahora eres ${f}.` })}>{f}</button>;
                      })}
                    </div>
                  ) : !inUse && <button className="btn g sm" disabled={pending} onClick={() => run(() => setTitle(m, "a"), { ok: `Ahora eres ${info.forms[0]}.` })}>Usar</button>}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
