"use client";
import Link from "@/components/Link";
import { useEffect } from "react";
import { reportError } from "@/components/ErrorReporter";
import { Icon } from "@/components/Icon";

/** Si una pantalla falla, se avisa al jugador en simple, se reporta y se puede reintentar. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { reportError("pantalla", error); }, [error]);
  return (
    <main className="app"><div className="screen" style={{ justifyContent: "center", gap: 14 }}>
      <div className="banner err n4" role="alert"><Icon name="warn" size={18} />Algo falló al cargar esta pantalla.</div>
      <p className="sm">Ya nos llegó el reporte. Intenta de nuevo; si sigue fallando, regresa al inicio.</p>
      <button className="btn p" onClick={() => retry()}>Reintentar</button>
      <Link href="/inicio" className="btn g">Ir al inicio</Link>
    </div></main>
  );
}
