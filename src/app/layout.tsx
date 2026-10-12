import type { Metadata, Viewport } from "next";
import "@fontsource/ibm-plex-sans-arabic/300.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "./globals.css";
import { Suspense } from "react";
import { LocaleShell } from "@/components/shell/locale-shell";
import { ErrorReporter } from "@/components/site/error-reporter";

export const metadata: Metadata = {
  title: { default: "Oplex", template: "%s · Oplex" },
  description: "Your proactive personal AI assistant",
  applicationName: "Oplex",
  appleWebApp: { capable: true, title: "Oplex", statusBarStyle: "black-translucent" },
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

// The splash plays once per browser session: the first load leaves a flag, later loads hide it before the first paint.
const SPLASH = `try{if(sessionStorage.getItem("nova:splash"))document.documentElement.dataset.splash="seen";else sessionStorage.setItem("nova:splash","1")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning data-scroll-behavior="smooth" className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: SET_DIR }} />
        <script dangerouslySetInnerHTML={{ __html: SPLASH }} />
      </head>
      <body className="min-h-full flex flex-col">
        <div className="nova-splash" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/oplex.png" alt="" className="nova-splash-logo" width={150} height={150} />
          <p className="nova-splash-name">OPLEX</p>
        </div>
        <ErrorReporter />
        <Suspense fallback={null}>
          <LocaleShell>{children}</LocaleShell>
        </Suspense>
      </body>
    </html>
  );
}
