import type { CapacitorConfig } from "@capacitor/cli";

/**
 * NOVA's phone app is the same web app inside a native shell. The shell adds what a browser can never do:
 * keep tracking position while the screen is off (a foreground service) and read the phone's own step counter.
 *
 * Point it at your NOVA address (must be https):   CAP_SERVER_URL=https://nova.example.com npx cap sync
 */
const url = process.env.CAP_SERVER_URL;
if (!url || !url.startsWith("https://")) throw new Error("Set CAP_SERVER_URL to your https NOVA address, e.g. CAP_SERVER_URL=https://nova.example.com npx cap sync");

const config: CapacitorConfig = {
  appId: "app.nova.assistant",
  appName: "NOVA",
  webDir: "www",
  server: { url, cleartext: false, allowNavigation: [new URL(url).host] },
  android: {
    // Without it Android stops delivering background locations after ~5 minutes (plugin docs).
    useLegacyBridge: true,
  },
  plugins: {
    // Native HTTP: after 5 minutes in the background Android throttles the WebView's own network calls, native ones aren't.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
