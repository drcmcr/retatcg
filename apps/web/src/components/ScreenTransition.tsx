import { ViewTransition, type ReactNode } from "react";

/**
 * Transición de pantalla. Va en los template.tsx (se montan de nuevo en cada navegación, así corren entrada y salida).
 * Adelante (nav-forward) la pantalla nueva entra desde la derecha; atrás (nav-back), al revés; la barra inferior
 * (nav-tab) y lo demás, un fundido cruzado parejo. En gama baja todo es fundido corto (ver globals.css).
 * Los refrescos en vivo (router.refresh) no animan: no traen tipo y el "update" sin tipo va en none.
 * El CSS decide la intensidad según data-motion (ver globals.css).
 */
export function ScreenTransition({ children }: { children: ReactNode }) {
  // Entrar o salir (cambia de sección): siempre anima. Actualizar (misma sección, otra ruta o refresco en vivo):
  // solo si la navegación trae tipo; los refrescos no traen y no animan.
  const kinds = { "nav-back": "vt-back", "nav-tab": "vt-tab", "nav-forward": "vt-forward", default: "vt-fade" };
  const update = { "nav-back": "vt-back", "nav-tab": "vt-tab", "nav-forward": "vt-forward", default: "none" };
  return (
    // Mismo nombre en la pantalla vieja y la nueva: el navegador las trata como un solo grupo y hace un fundido cruzado parejo.
    <ViewTransition name="pantalla" share={kinds} enter={kinds} exit={kinds} update={update} default="none">
      {children}
    </ViewTransition>
  );
}
