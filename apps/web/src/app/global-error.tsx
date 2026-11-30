"use client";
import { useEffect } from "react";
import { reportError } from "@/components/ErrorReporter";

/** Falla de toda la app (incluido el marco): página mínima con los colores de Reta, sin depender de los estilos. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { reportError("global", error); }, [error]);
  return (
    <html lang="es-MX">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0E0E12", color: "#F4F4F5", fontFamily: "system-ui, sans-serif" }}>
        <title>Algo falló · Reta</title>
        <main style={{ maxWidth: 360, padding: 24, display: "flex", flexDirection: "column", gap: 14 }}>
          <h1 style={{ margin: 0, fontSize: 24 }}>Algo falló en Reta</h1>
          <p style={{ margin: 0, color: "#B4B4BE" }}>Ya nos llegó el reporte. Intenta de nuevo.</p>
          <button onClick={() => retry()} style={{ minHeight: 48, border: 0, background: "#AAFF01", color: "#0E0E12", fontWeight: 800, fontSize: 16 }}>Reintentar</button>
          <a href="/inicio" style={{ color: "#01EEFE" }}>Ir al inicio</a>
        </main>
      </body>
    </html>
  );
}
