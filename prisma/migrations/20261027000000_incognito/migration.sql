-- Hidden (incognito) chats
ALTER TABLE "conversation" ADD COLUMN "incognito" BOOLEAN NOT NULL DEFAULT false;
