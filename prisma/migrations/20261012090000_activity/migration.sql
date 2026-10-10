-- AlterTable
ALTER TABLE "user_preference" ADD COLUMN "activityEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "activity_segment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "startAt" DATETIME NOT NULL,
    "endAt" DATETIME NOT NULL,
    "steps" INTEGER NOT NULL DEFAULT 0,
    "distanceM" INTEGER NOT NULL DEFAULT 0,
    "maxSpeedKmh" INTEGER NOT NULL DEFAULT 0,
    "startLat" REAL,
    "startLon" REAL,
    "endLat" REAL,
    "endLon" REAL,
    "stepSource" TEXT,
    CONSTRAINT "activity_segment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "activity_segment_userId_startAt_idx" ON "activity_segment"("userId", "startAt");
