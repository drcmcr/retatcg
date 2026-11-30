"use client";
// Monitoreo de errores del navegador: lo que falla en el teléfono de un jugador queda en los logs de Vercel
// (get_runtime_errors los agrupa). Máximo 5 reportes por página para no inundar.
import { useEffect } from "react";
import { reportClientError } from "@/actions/player";

let sent = 0;
export function reportError(where: string, e: unknown) {
  if (sent >= 5) return;
  sent++;
  const msg = e instanceof Error ? `${e.name}: ${e.message}${(e as { digest?: string }).digest ? ` · digest ${(e as { digest?: string }).digest}` : ""}` : String(e);
  const path = typeof location !== "undefined" ? location.pathname : "";
  void reportClientError(where, `${msg} · ${path} · ${typeof navigator !== "undefined" ? navigator.userAgent : ""}`).catch(() => {});
}

export function ErrorReporter() {
  useEffect(() => {
    const onError = (ev: ErrorEvent) => reportError("js", ev.error ?? ev.message);
    const onRejection = (ev: PromiseRejectionEvent) => reportError("promesa", ev.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
