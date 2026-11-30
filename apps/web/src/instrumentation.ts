// Errores del servidor (páginas, acciones y rutas) a Sentry, si hay DSN.
// Sin datos personales: sin IP, sin cookies ni cuerpos de petición, sin trazas de rendimiento.
import type { Instrumentation } from "next";
import { SENTRY_DSN as DSN, sentryOptions } from "@/lib/sentry";

export async function register() {
  if (!DSN) return;
  const S = await import("@sentry/nextjs");
  S.init({ ...sentryOptions, dataCollection: { ...sentryOptions.dataCollection, httpBodies: [] }, environment: process.env.VERCEL_ENV ?? "development" });
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (!DSN) return;
  const S = await import("@sentry/nextjs");
  S.captureRequestError(err, request, context);
};
