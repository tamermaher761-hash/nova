// One-time setup for phone notifications: generates VAPID keys and appends them to .env.
// The private key is written to .env only — never printed.
import { readFileSync, appendFileSync, existsSync } from "node:fs";
import webpush from "web-push";

const file = ".env";
const current = existsSync(file) ? readFileSync(file, "utf8") : "";
if (/^VAPID_PRIVATE_KEY=/m.test(current)) {
  console.log("✓ VAPID keys already exist in .env — nothing to do.");
  process.exit(0);
}
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
appendFileSync(file, `${current.endsWith("\n") || !current ? "" : "\n"}\n# Web Push (phone notifications)\nVAPID_PUBLIC_KEY="${publicKey}"\nVAPID_PRIVATE_KEY="${privateKey}"\n`);
console.log("✓ Added VAPID keys to .env. Restart the server (npm run dev).");
