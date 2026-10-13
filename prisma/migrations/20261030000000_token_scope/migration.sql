-- A secret can be for bank texts or for the calendar feed
ALTER TABLE "ingest_token" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'sms';
