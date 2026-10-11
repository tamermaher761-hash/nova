-- Deeper memory: episodes (what happened / who said what, with a date and a person)
ALTER TYPE "MemoryCategory" ADD VALUE 'EPISODE';
ALTER TYPE "EntityType" ADD VALUE 'EXPENSE';
ALTER TYPE "Source" ADD VALUE 'SMS';

ALTER TABLE "memory" ADD COLUMN "person" TEXT, ADD COLUMN "happenedAt" TIMESTAMP(3);

-- Money
CREATE TYPE "ExpenseKind" AS ENUM ('EXPENSE', 'INCOME');
CREATE TYPE "ExpenseCategory" AS ENUM ('FOOD', 'GROCERIES', 'TRANSPORT', 'FUEL', 'BILLS', 'RENT', 'SHOPPING', 'HEALTH', 'EDUCATION', 'ENTERTAINMENT', 'TRAVEL', 'TRANSFER', 'SALARY', 'OTHER');

CREATE TABLE "expense" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ExpenseKind" NOT NULL DEFAULT 'EXPENSE',
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'JOD',
    "merchant" TEXT,
    "category" "ExpenseCategory" NOT NULL DEFAULT 'OTHER',
    "note" TEXT,
    "spentAt" TIMESTAMP(3) NOT NULL,
    "source" "Source" NOT NULL DEFAULT 'MANUAL',
    "fingerprint" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ingest_token" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Phone',
    "tokenHash" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingest_token_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "expense_userId_fingerprint_key" ON "expense"("userId", "fingerprint");
CREATE INDEX "expense_userId_spentAt_idx" ON "expense"("userId", "spentAt" DESC);
CREATE UNIQUE INDEX "ingest_token_tokenHash_key" ON "ingest_token"("tokenHash");
CREATE INDEX "ingest_token_userId_idx" ON "ingest_token"("userId");

ALTER TABLE "expense" ADD CONSTRAINT "expense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ingest_token" ADD CONSTRAINT "ingest_token_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same rule as every other table: row level security on, no policies (the app talks to the database directly)
ALTER TABLE "expense" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ingest_token" ENABLE ROW LEVEL SECURITY;
