import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ToastProvider } from "@/components/client";
import { ServiceWorker } from "@/components/Push";
import { ErrorReporter } from "@/components/ErrorReporter";
import { MaintenanceWatcher } from "@/components/MaintenanceWatcher";
import { MotionTier } from "@/components/Motion";
import { PullToRefresh } from "@/components/PullToRefresh";
import { MOTION_BOOT } from "@/lib/motion";
import "./globals.css";

const bricolage = localFont({ src: "../fonts/bricolage.woff2", variable: "--font-bricolage", weight: "200 800", display: "swap" });
const jersey15 = localFont({ src: "../fonts/jersey15.woff2", variable: "--font-jersey15", weight: "400", display: "swap" });
const jersey20 = localFont({ src: "../fonts/jersey20.woff2", variable: "--font-jersey20", weight: "400", display: "swap" });
const jetbrains = localFont({
  src: [
    { path: "../fonts/jetbrains-500.woff2", weight: "500" },
    { path: "../fonts/jetbrains-700.woff2", weight: "700" },
  ],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Reta · Torneos de TCG Pocket", template: "%s · Reta" },
  description: "Organiza y juega torneos de TCG Pocket: contraseña de partida automática, rangos por temporada y tu tarjeta de cazador.",
  applicationName: "Reta",
  appleWebApp: { capable: true, title: "Reta", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0E0E12",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-MX" className={`${bricolage.variable} ${jersey15.variable} ${jersey20.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        {/* Nivel de movimiento (full / lite / off) antes de pintar: sin saltos al cargar. */}
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      </head>
      <body>
        {/* iOS 26 difumina lo que queda bajo la barra de estado en apps instaladas; una franja sólida fija lo evita. */}
        <div className="sbar" aria-hidden="true" />
        <ToastProvider>{children}</ToastProvider>
        <MotionTier />
        <PullToRefresh />
        <ServiceWorker />
        <ErrorReporter />
        <MaintenanceWatcher />
      </body>
    </html>
  );
}
