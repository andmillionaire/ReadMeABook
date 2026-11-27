-- Per-user ebook destination override for ebook organization.
-- Nullable: NULL = use the global `media_dir` configuration value (previous behaviour).
-- When set, must be an absolute path valid INSIDE the container (bind-mounted).
-- Only the ebook branch of organize-files reads this; audiobook organization always uses media_dir.
ALTER TABLE "users" ADD COLUMN "ebook_destination_path" TEXT;
