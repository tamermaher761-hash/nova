/**
 * Dev seed: one demo user with Asia/Amman preferences.
 * Real accounts are created through Better Auth sign-up (next step);
 * this only exists so we can inspect the schema in Prisma Studio.
 */
import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL! }) });

async function main() {
  const user = await db.user.upsert({
    where: { email: "demo@nova.local" },
    update: {},
    create: {
      name: "Demo",
      email: "demo@nova.local",
      preference: { create: { timezone: "Asia/Amman", locale: "ar" } },
    },
    include: { preference: true },
  });
  console.log(`Seeded user ${user.email} (tz=${user.preference?.timezone})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
