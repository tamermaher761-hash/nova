/**
 * Run a command with the variables of another env file:  node scripts/with-env.mjs .env.supabase -- next dev
 * Variables set here win over .env (Next.js and Prisma never override what is already in the environment).
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";

const [file, sep, ...cmd] = process.argv.slice(2);
if (!file || sep !== "--" || !cmd.length) {
  console.error("usage: node scripts/with-env.mjs <env-file> -- <command…>");
  process.exit(2);
}
if (!existsSync(file)) {
  console.error(`✗ ${file} doesn't exist. Copy ${file}.example to ${file} and fill it in.`);
  process.exit(2);
}
const extra = parse(readFileSync(file));
const p = spawn(cmd.join(" "), { stdio: "inherit", shell: true, env: { ...process.env, ...extra } });
p.on("exit", (code) => process.exit(code ?? 1));
