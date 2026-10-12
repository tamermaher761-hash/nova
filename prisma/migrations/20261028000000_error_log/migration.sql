-- The error log shown in /admin/errors
CREATE TABLE "error_log" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'ERROR',
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "path" TEXT,
    "userId" TEXT,
    "detail" JSONB,
    "count" INTEGER NOT NULL DEFAULT 1,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "error_log_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "error_log_fingerprint_key" ON "error_log"("fingerprint");
CREATE INDEX "error_log_lastAt_idx" ON "error_log"("lastAt" DESC);
CREATE INDEX "error_log_source_lastAt_idx" ON "error_log"("source", "lastAt" DESC);

ALTER TABLE "error_log" ENABLE ROW LEVEL SECURITY;
