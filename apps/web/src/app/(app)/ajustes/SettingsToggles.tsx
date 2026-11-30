"use client";
import { setPrivateProfile, updatePrivateData } from "@/actions/profile";
import { useAction } from "@/components/client";
import { Icon, type IconName } from "@/components/Icon";
import { PushToggle } from "@/components/Push";
import { useEffect, useState } from "react";
import { applyMotionPref, readMotionPref, type MotionPref } from "@/lib/motion";

/** Animaciones en este teléfono: automático según el equipo, o fijo. "Reducir movimiento" manda sobre esto. */
function MotionChoice({ disabled }: { disabled: boolean }) {
  const [pref, setPref] = useState<MotionPref>("auto");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- la preferencia vive en este teléfono (localStorage)
  useEffect(() => { setPref(readMotionPref()); }, []);
  const opts: [MotionPref, string][] = [["auto", "Automático"], ["full", "Completas"], ["lite", "Ligeras"]];
  return (
    <div className="box n4 col" style={{ gap: 8, opacity: disabled ? 0.6 : 1 }}>
      <span className="ttl" style={{ fontWeight: 700 }}>Animaciones en este teléfono</span>
      <div className="seg" role="radiogroup" aria-label="Animaciones en este teléfono">
        {opts.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={pref === v} disabled={disabled}
            onClick={() => { setPref(v); applyMotionPref(v); }}>{l}</button>
        ))}
      </div>
      <span className="xs">{disabled ? "Tienes activado “Reducir movimiento”." : "Automático usa animaciones ligeras en teléfonos con poca memoria o si notamos que se traba."}</span>
    </div>
  );
}

function Toggle({ on, onChange, label, sub, icon }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string; icon: IconName }) {
  return (
    <button className="li n4" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <Icon name={icon} />
      <span className="grow"><span className="ttl">{label}</span>{sub && <span className="xs">{sub}</span>}</span>
      <span aria-hidden="true" style={{ width: 44, height: 26, padding: 3, background: on ? "var(--lime)" : "var(--card)", boxShadow: on ? "none" : "inset 0 0 0 2px var(--line)", display: "flex", justifyContent: on ? "flex-end" : "flex-start" }}>
        <i style={{ width: 20, height: 20, background: on ? "var(--bg)" : "var(--line)" }} />
      </span>
    </button>
  );
}

export function SettingsToggles({ isPrivate, notify, reduceMotion, pocket }: { isPrivate: boolean; notify: Record<string, boolean>; reduceMotion: boolean; pocket: { name: string; friendId: string; tz: string } }) {
  const { run } = useAction();
  const [rm, setRm] = useState(reduceMotion);
  // Lo guardado en la cuenta manda también en este teléfono.
  useEffect(() => { if (reduceMotion && readMotionPref() !== "off") applyMotionPref("off"); }, [reduceMotion]);
  const save = (n: Record<string, boolean>, rm?: boolean) => run(() => updatePrivateData(pocket.name, pocket.friendId, pocket.tz, n, rm));
  return (
    <div className="list">
      <PushToggle />
      <Toggle icon="trophy" label="Avisos de torneo" sub="Rondas, mesas, casos y anuncios" on={notify.torneo !== false} onChange={(v) => save({ ...notify, torneo: v })} />
      <Toggle icon="megaphone" label="Correos de torneos" sub="Boletín semanal y avisos de torneos del día" on={notify.correos !== false} onChange={(v) => save({ ...notify, correos: v })} />
      <Toggle icon="users" label="Avisos sociales" sub="Seguidores y actividad" on={!!notify.social} onChange={(v) => save({ ...notify, social: v })} />
      <Toggle icon="eye" label="Perfil privado" sub="Solo te ve quien juega contigo; sales del ranking público" on={isPrivate} onChange={(v) => run(() => setPrivateProfile(v), { ok: v ? "Tu perfil ahora es privado." : "Tu perfil ahora es público." })} />
      <Toggle icon="zap" label="Reducir movimiento" sub="Apaga transiciones, brillos y celebraciones" on={rm} onChange={(v) => { setRm(v); applyMotionPref(v ? "off" : "auto"); save(notify, v); }} />
      <MotionChoice disabled={rm} />
    </div>
  );
}
