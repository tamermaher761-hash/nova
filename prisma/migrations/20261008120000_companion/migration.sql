-- NOVA 2: companion features (auto-memory, location, style learning, rolling summaries)
ALTER TABLE "user_preference" ADD COLUMN "autoMemory" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "user_preference" ADD COLUMN "locationEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "user_preference" ADD COLUMN "lastLat" REAL;
ALTER TABLE "user_preference" ADD COLUMN "lastLon" REAL;
ALTER TABLE "user_preference" ADD COLUMN "lastPlace" TEXT;
ALTER TABLE "user_preference" ADD COLUMN "locationAt" DATETIME;
ALTER TABLE "user_preference" ADD COLUMN "styleProfile" TEXT;
ALTER TABLE "user_preference" ADD COLUMN "styleUpdatedAt" DATETIME;
ALTER TABLE "conversation" ADD COLUMN "summarizedUntil" DATETIME;
