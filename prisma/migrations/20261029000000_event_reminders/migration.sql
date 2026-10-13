-- Per-event reminder times
ALTER TABLE "event" ADD COLUMN "reminderOffsets" JSONB;
