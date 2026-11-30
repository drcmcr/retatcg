import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Link de la app. Por omisión marca la navegación como "hacia adelante" para que la pantalla entre con
 * un fundido (ver ScreenTransition). Volver usa "nav-back"; la barra inferior, "nav-tab"; las pestañas, "tab".
 */
export default function Link({ transitionTypes = ["nav-forward"], ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink transitionTypes={transitionTypes} {...props} />;
}
