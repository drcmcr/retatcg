"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Si empieza un mantenimiento con la app abierta, lleva a la página de aviso (el staff con acceso sigue). */
export function MaintenanceWatcher() {
  const path = usePathname();
  useEffect(() => {
    if (path.startsWith("/mantenimiento") || path.startsWith("/entrar") || path.startsWith("/auth")) return;
    let stop = false;
    async function check() {
      if (stop || document.visibilityState !== "visible" || document.cookie.includes("reta_mant_staff=1")) return;
      try {
        const { data } = await supabaseBrowser().rpc("maintenance_status");
        if (!stop && (data as { on?: boolean } | null)?.on) window.location.assign(`/mantenimiento?volver=${encodeURIComponent(location.pathname + location.search)}`);
      } catch { /* sin red: no hace nada */ }
    }
    const id = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", check); };
  }, [path]);
  return null;
}
