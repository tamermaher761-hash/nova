-- Places diary (opt-in): named places + visits
ALTER TABLE "user_preference" ADD COLUMN "locationHistory" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "saved_place" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" REAL NOT NULL,
    "lon" REAL NOT NULL,
    "radiusM" INTEGER NOT NULL DEFAULT 150,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "saved_place_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "location_visit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "lat" REAL NOT NULL,
    "lon" REAL NOT NULL,
    "place" TEXT,
    "placeId" TEXT,
    "arrivedAt" DATETIME NOT NULL,
    "lastSeenAt" DATETIME NOT NULL,
    CONSTRAINT "location_visit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "location_visit_placeId_fkey" FOREIGN KEY ("placeId") REFERENCES "saved_place" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "saved_place_userId_idx" ON "saved_place"("userId");

-- CreateIndex
CREATE INDEX "location_visit_userId_arrivedAt_idx" ON "location_visit"("userId", "arrivedAt");
