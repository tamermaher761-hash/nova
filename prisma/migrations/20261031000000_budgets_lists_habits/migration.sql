-- Budgets, lists and habits
CREATE TABLE "budget" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "ExpenseCategory",
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'JOD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "budget_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "budget_userId_idx" ON "budget"("userId");
ALTER TABLE "budget" ADD CONSTRAINT "budget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "user_list" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_list_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "user_list_userId_idx" ON "user_list"("userId");
ALTER TABLE "user_list" ADD CONSTRAINT "user_list_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "list_item" (
    "id" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "list_item_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "list_item_listId_idx" ON "list_item"("listId");
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_listId_fkey" FOREIGN KEY ("listId") REFERENCES "user_list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "habit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "perWeek" INTEGER NOT NULL DEFAULT 7,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "habit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "habit_userId_idx" ON "habit"("userId");
ALTER TABLE "habit" ADD CONSTRAINT "habit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "habit_log" (
    "id" TEXT NOT NULL,
    "habitId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    CONSTRAINT "habit_log_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "habit_log_habitId_day_key" ON "habit_log"("habitId", "day");
ALTER TABLE "habit_log" ADD CONSTRAINT "habit_log_habitId_fkey" FOREIGN KEY ("habitId") REFERENCES "habit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "budget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_list" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "list_item" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "habit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "habit_log" ENABLE ROW LEVEL SECURITY;
