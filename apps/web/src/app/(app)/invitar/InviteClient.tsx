"use client";
import { useState } from "react";
import { claimReferral } from "@/actions/invite";
import { useAction, useToast } from "@/components/client";
import { Icon } from "@/components/Icon";

/** Compartir el enlace (hoja nativa del teléfono) o copiarlo. */
export function ShareInvite({ url, code }: { url: string; code: string }) {
  const toast = useToast();
  const text = `Juega torneos de TCG Pocket conmigo en Reta. Crea tu cuenta con mi enlace o usa mi código ${code}.`;
  async function share() {
    try {
      if (navigator.share) { await navigator.share({ title: "Reta", text, url }); return; }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
    await copy();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast({ tone: "ok", text: "Enlace copiado." }); }
    catch { toast({ tone: "err", text: "No se pudo copiar. Mantén presionado el enlace para copiarlo." }); }
  }
  return (
    <div className="row" style={{ gap: 8 }}>
      <button type="button" className="btn p grow" onClick={share}><Icon name="share" size={20} />Compartir mi enlace</button>
      <button type="button" className="btn g" style={{ width: "auto" }} onClick={copy} aria-label="Copiar enlace"><Icon name="copy" size={20} /></button>
    </div>
  );
}

/** Poner el código de quien me invitó (primeros 7 días y antes de terminar un torneo). */
export function ClaimForm({ initial }: { initial?: string | null }) {
  const [code, setCode] = useState(initial ?? "");
  const { run, pending } = useAction();
  const clean = code.toUpperCase().replace(/[\s-]/g, "");
  return (
    <form className="col" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void run(() => claimReferral(clean), { ok: "Listo. Ya cuenta tu invitación." }); }}>
      <div className="fld"><label htmlFor="codigo-amigo">¿Te invitó alguien? Escribe su código</label>
        <input id="codigo-amigo" className="inp mono" value={code} maxLength={8} placeholder="ABC123" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value)} /></div>
      <button className="btn g" disabled={clean.length !== 6 || pending}>{pending ? "Guardando…" : "Guardar código"}</button>
    </form>
  );
}
