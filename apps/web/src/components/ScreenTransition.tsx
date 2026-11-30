import { ViewTransition, type ReactNode } from "react";

/**
 * Transición de pantalla. Va en los template.tsx (se montan de nuevo en cada navegación, así corren entrada y salida).
 * - nav-back (botón Volver): la pantalla nueva entra desde la izquierda.
 * - nav-tab (barra inferior): fundido corto, sin dirección.
 * - cualquier otra navegación: fundido con subida de 8 px.
 * Los refrescos en vivo (router.refresh) no animan: no traen tipo y el "update" sin tipo va en none.
 * El CSS decide la intensidad según data-motion (ver globals.css).
 */
export function ScreenTransition({ children }: { children: ReactNode }) {
  // Entrar o salir (cambia de sección): siempre anima. Actualizar (misma sección, otra ruta o refresco en vivo):
  // solo si la navegación trae tipo; los refrescos no traen y no animan.
  const kinds = { "nav-back": "vt-back", "nav-tab": "vt-tab", "nav-forward": "vt-fade", default: "vt-fade" };
  const update = { "nav-back": "vt-back", "nav-tab": "vt-tab", "nav-forward": "vt-fade", default: "none" };
  return (
    <ViewTransition enter={kinds} exit={kinds} update={update} default="none">
      {children}
    </ViewTransition>
  );
}
