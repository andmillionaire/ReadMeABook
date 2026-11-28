-- Identity for books sourced outside Audible (ebook-only search results).
-- Audible rows keep audible_asin and leave this NULL; Postgres allows many
-- NULLs under a unique index, so existing rows are unaffected.
ALTER TABLE "audiobooks" ADD COLUMN "source_key" TEXT;
CREATE UNIQUE INDEX "audiobooks_source_key_key" ON "audiobooks"("source_key");
