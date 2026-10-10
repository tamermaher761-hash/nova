import type { Metadata, Viewport } from "next";
import "@fontsource/ibm-plex-sans-arabic/300.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "./globals.css";
import { Suspense } from "react";
import { LocaleShell } from "@/components/shell/locale-shell";

export const metadata: Metadata = {
  title: { default: "NOVA", template: "%s · NOVA" },
  description: "Your proactive personal AI assistant",
  applicationName: "NOVA",
  appleWebApp: { capable: true, title: "NOVA", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // edge-to-edge when installed; safe-area insets handle the notch
  themeColor: "#09090a",
  colorScheme: "dark",
};

// The page direction and language are set from the saved choice before the first paint (so there is no flash), and again by LocaleShell.
const SET_DIR = `try{var m=document.cookie.match(/(?:^|; )nova_locale=(ar|en)/);var l=m?m[1]:((navigator.language||"ar").toLowerCase().indexOf("ar")===0?"ar":"en");var d=document.documentElement;d.lang=l;d.dir=l==="ar"?"rtl":"ltr"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning data-scroll-behavior="smooth" className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: SET_DIR }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Suspense fallback={null}>
          <LocaleShell>{children}</LocaleShell>
        </Suspense>
      </body>
    </html>
  );
}
