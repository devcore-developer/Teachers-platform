-- School-level certificate setting: optional General Manager signature.
--
-- Adds School.showGeneralManagerOnCertificates (BOOLEAN NOT NULL DEFAULT
-- false). Every existing school receives FALSE — certificates render
-- exactly as before until a school's General Manager explicitly enables
-- the setting. No row rewrites, no data removal.
--
-- IDEMPOTENT migration: ADD COLUMN IF NOT EXISTS applies cleanly even
-- when an earlier `prisma db push` (or a partial roll-out) already
-- created the column on the same database (PostgreSQL error 42701
-- "column already exists" — the same lesson as the
-- teacher_branch_manager_assignment migration).

-- AddColumn (skipped when the column already exists)
ALTER TABLE "schools" ADD COLUMN IF NOT EXISTS "showGeneralManagerOnCertificates" BOOLEAN NOT NULL DEFAULT false;