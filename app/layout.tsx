import type { Metadata, Viewport } from "next";
import "./globals.css";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister";
import DisplayModeTracker from "../components/DisplayModeTracker";
import { PALETTE as CLASSIC } from "../lib/theme";
import { PALETTE as CANYON } from "../lib/themeCanyon";

// Look toggle: the classic (current live board) look is the default.
// Set CANYON=1 (or NEXT_PUBLIC_CANYON=1) to show the canyon redesign.
export const dynamic = "force-dynamic";
const canyonOn = () => !(process.env.CANYON === "0" || process.env.NEXT_PUBLIC_CANYON === "0");

export const metadata: Metadata = {
  title: "BYO-AI Hub",
  description: "Private",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg", apple: "/icons/apple-touch-icon.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "BYO-AI Hub", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export function generateViewport(): Viewport {
  if (canyonOn()) {
    return {
      width: "device-width",
      initialScale: 1,
      viewportFit: "cover",
      themeColor: [
        { media: "(prefers-color-scheme: dark)", color: "#12100e" },
        { media: "(prefers-color-scheme: light)", color: "#dfd0b8" },
      ],
    };
  }
  return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#d7b89a" };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const canyon = canyonOn();
  const P = canyon ? CANYON : CLASSIC;
  return (
    <html lang="en" dir="ltr" data-canyon={canyon ? "1" : undefined}>
      <body
        style={{
          margin: 0,
          background: P.page,
          color: P.text,
          fontFamily: P.font,
          colorScheme: canyon ? "dark light" : "dark",
          WebkitTextSizeAdjust: "100%",
        }}
      >
        {process.env.BACKUP_MODE === "1" && (
          <div
            role="status"
            data-backup-banner="1"
            style={{
              padding: "4px 10px",
              fontSize: 12,
              textAlign: "center",
              opacity: 0.85,
              background: "rgba(0,0,0,0.25)",
              borderBottom: "1px solid rgba(255,255,255,0.15)",
            }}
          >
            Backup copy (read-only snapshot). Bot replies sent here sync back to the main board when it returns.
          </div>
        )}
        <DisplayModeTracker />
        {children}
        {!canyon && <ServiceWorkerRegister />}
      </body>
    </html>
  );
}
