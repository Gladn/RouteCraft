import type { Metadata } from "next";
import localFont from "next/font/local";
import { ConnectionProvider } from "@/presentation/connectivity/connection-provider";
import { ConnectionStatus } from "@/presentation/connectivity/connection-status";
import { PwaRuntime } from "@/presentation/pwa/pwa-runtime";
import { SavedAddressProvider } from "@/presentation/saved-addresses/saved-address-provider";
import { OfflineMapsProvider } from "@/presentation/offline-maps/offline-maps-provider";
import "./globals.css";

const routeCraftFont = localFont({
  src: "../../public/fonts/InterVariable.woff2",
  variable: "--font-routecraft",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: true,
  fallback: ["system-ui", "Segoe UI", "Arial"],
});

export const metadata: Metadata = {
  title: "RouteCraft — оптимизатор маршрута",
  description: "Найдите лучший порядок посещения нескольких адресов.",
  manifest: "/manifest.webmanifest",
  applicationName: "RouteCraft",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "RouteCraft",
  },
  icons: { icon: "/icons/routecraft-icon.svg", apple: "/icons/routecraft-icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body
        className={`${routeCraftFont.variable} ${routeCraftFont.className}`}
        suppressHydrationWarning
      >
        <ConnectionProvider>
          <PwaRuntime>
            <ConnectionStatus />
            <SavedAddressProvider><OfflineMapsProvider>{children}</OfflineMapsProvider></SavedAddressProvider>
          </PwaRuntime>
        </ConnectionProvider>
      </body>
    </html>
  );
}
