"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Revisa cada 30 s si ya terminó; cuando sí, regresa a donde iba. */
export function ComebackCheck({ back }: { back: string }) {
  const [checking, setChecking] = useState(false);
  const [last, setLast] = useState<Date | null>(null);
  async function check() {
    setChecking(true);
    try {
      const { data } = await supabaseBrowser().rpc("maintenance_status");
      if (data && !(data as { on: boolean }).on) { window.location.replace(back); return; }
    } catch { /* se intenta de nuevo */ }
    setLast(new Date());
    setChecking(false);
  }
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") void check(); }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="col" style={{ gap: 8 }}>
      <button className="btn g" onClick={() => void check()} disabled={checking}>{checking ? "Revisando…" : "Revisar si ya volvimos"}</button>
      <span className="xs" role="status" aria-live="polite">
        Esta página revisa sola cada 30 segundos y te regresa cuando terminemos.{last ? ` Última revisión: ${last.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}.` : ""}
      </span>
    </div>
  );
}
