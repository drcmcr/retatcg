"use client";
// Monitoreo de errores del navegador: lo que falla en el teléfono de un jugador queda en los logs de Vercel
// (get_runtime_errors los agrupa) y, si hay DSN, también en Sentry. Máximo 5 reportes por página para no inundar.
// Sentry va sin datos personales (sin IP, sin cookies, sin grabar la pantalla) y solo se carga si hay DSN.
import { useEffect } from "react";
import { reportClientError } from "@/actions/player";
import { SENTRY_DSN, sentryOptions } from "@/lib/sentry";

type SentryMod = typeof import("@sentry/nextjs");
let sentry: Promise<SentryMod | null> | null = null;

function loadSentry(): Promise<SentryMod | null> {
  if (!SENTRY_DSN) return Promise.resolve(null);
  sentry ??= import("@sentry/nextjs").then((S) => {
    S.init({ ...sentryOptions, dataCollection: { ...sentryOptions.dataCollection, httpBodies: [] }, environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? "development" });
    return S;
  }).catch(() => null);
  return sentry;
}

let sent = 0;
export function reportError(where: string, e: unknown) {
  if (sent >= 5) return;
  sent++;
  const msg = e instanceof Error ? `${e.name}: ${e.message}${(e as { digest?: string }).digest ? ` · digest ${(e as { digest?: string }).digest}` : ""}` : String(e);
  const path = typeof location !== "undefined" ? location.pathname : "";
  void reportClientError(where, `${msg} · ${path} · ${typeof navigator !== "undefined" ? navigator.userAgent : ""}`).catch(() => {});
  // Los errores sueltos (js, promesa) ya los atrapa Sentry por su cuenta; aquí van los de las pantallas de error y las capturas.
  if (where !== "js" && where !== "promesa") void loadSentry().then((S) => S?.captureException(e, { tags: { donde: where } }));
}

export function ErrorReporter() {
  useEffect(() => {
    void loadSentry();
    const onError = (ev: ErrorEvent) => reportError("js", ev.error ?? ev.message);
    const onRejection = (ev: PromiseRejectionEvent) => reportError("promesa", ev.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
