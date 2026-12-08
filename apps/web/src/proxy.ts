import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Rutas que se ven sin cuenta.
const PUBLIC = [/^\/$/, /^\/entrar/, /^\/auth\//, /^\/t\//, /^\/torneos$/, /^\/torneo\/[^/]+$/, /^\/torneo\/[^/]+\/reglas$/, /^\/i\//, /^\/jugador\//, /^\/medalla\//, /^\/beta-18/, /^\/guia/, /^\/baja\//, /^\/api\/baja\//, /^\/legal/, /^\/api\/og/, /^\/manifest/, /^\/sw\.js/, /^\/offline/, /^\/laboratorio/, /^\/r\//, /^\/mantenimiento/];

// Mantenimiento: lo que sigue abierto (entrar para que el staff pueda pasar, dar de baja correos y lo de la app instalada).
const DURING_MAINTENANCE = [/^\/mantenimiento/, /^\/entrar/, /^\/auth\//, /^\/baja\//, /^\/api\/baja\//, /^\/legal/, /^\/manifest/, /^\/sw\.js/, /^\/offline/];
const BYPASS_COOKIE = "reta_mant_staff";

// Estado del mantenimiento con caché corta por instancia: una consulta cada 15 s como máximo.
let cached: { on: boolean; at: number } = { on: false, at: 0 };
async function inMaintenance(): Promise<boolean> {
  if (Date.now() - cached.at < 15_000) return cached.on;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/maintenance_status`, {
      method: "POST", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "Content-Type": "application/json" }, body: "{}",
      signal: AbortSignal.timeout(1500), cache: "no-store",
    });
    if (res.ok) cached = { on: !!(await res.json())?.on, at: Date.now() };
    else cached = { ...cached, at: Date.now() };
  } catch {
    cached = { ...cached, at: Date.now() }; // Si no responde, se queda lo último que se supo.
  }
  return cached.on;
}

/** Refresca la sesión en cada petición, manda a /entrar a quien no tiene sesión en una ruta privada y aplica el mantenimiento. */
export async function proxy(request: NextRequest) {
  // La ruta viaja en un encabezado para que los layouts sepan en qué torneo están.
  const reqHeaders = new Headers(request.headers);
  reqHeaders.set("x-pathname", request.nextUrl.pathname);
  let response = NextResponse.next({ request: { headers: reqHeaders } });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        const h = new Headers(request.headers);
        h.set("x-pathname", request.nextUrl.pathname);
        response = NextResponse.next({ request: { headers: h } });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;

  const maintenance = await inMaintenance();
  if (maintenance && !DURING_MAINTENANCE.some((r) => r.test(path))) {
    // Un superadmin sigue entrando para revisar los cambios.
    const { data: isAdmin } = data?.claims ? await supabase.rpc("is_superadmin", { uid: data.claims.sub }) : { data: false };
    if (!isAdmin) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new NextResponse("Reta está en mantenimiento. Vuelve a intentarlo en unos minutos.", { status: 503, headers: { "Retry-After": "120", "Content-Type": "text/plain; charset=utf-8" } });
      }
      const url = request.nextUrl.clone();
      url.pathname = "/mantenimiento";
      url.search = path === "/" ? "" : `?volver=${encodeURIComponent(path + request.nextUrl.search)}`;
      const r = NextResponse.redirect(url, 307);
      r.headers.set("Retry-After", "120");
      r.cookies.delete(BYPASS_COOKIE);
      return r;
    }
    response.cookies.set(BYPASS_COOKIE, "1", { path: "/", sameSite: "lax", maxAge: 3600 });
  } else if (!maintenance && path.startsWith("/mantenimiento")) {
    // Ya terminó: de vuelta a donde iba.
    const back = request.nextUrl.searchParams.get("volver");
    const url = request.nextUrl.clone();
    url.pathname = back && back.startsWith("/") && !back.startsWith("//") ? back.split("?")[0]! : "/";
    url.search = back && back.includes("?") ? back.slice(back.indexOf("?")) : "";
    return NextResponse.redirect(url, 307);
  }
  if (!data?.claims && !PUBLIC.some((r) => r.test(path))) {
    const url = request.nextUrl.clone();
    url.pathname = "/entrar";
    url.search = `?siguiente=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|fonts/|.*\\.(?:png|jpg|svg|webp|woff2)$).*)"],
};
