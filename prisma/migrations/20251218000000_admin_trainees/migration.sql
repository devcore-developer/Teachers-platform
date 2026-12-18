-- Administrative trainees (متدرب إداري) — learner category + trainee
-- certificate support.
--
-- SAFE, ADDITIVE-ONLY migration (no row rewrites, no data removal):
--   users.learnerCategory        TEXT NOT NULL DEFAULT 'TEACHER'
--        Every existing user stays a TEACHER learner; trainees are
--        created only through the new registration path.
--   certificates.learnerType     TEXT NOT NULL DEFAULT 'TEACHER'
--        Every existing certificate keeps rendering with the existing
--        teacher template; template selection is decided by THIS
--        snapshot, never by the URL or a client choice.
--   certificates.trainerName     TEXT NULL
--   certificates.trainerTitle    TEXT NULL
--        Trainer signature snapshot for ADMIN_TRAINEE certificates only
--        (the course creator's display name at issuance). Teacher
--        certificates never carry a trainer signature.
--
-- IDEMPOTENT migration: ADD COLUMN IF NOT EXISTS applies cleanly even
-- when an earlier `prisma db push` (or a partial roll-out) already
-- created the columns on the same database (PostgreSQL error 42701
-- "column already exists" — the same lesson as the
-- school_gm_certificate_setting migration).

-- AddColumn (skipped when the column already exists)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "learnerCategory" TEXT NOT NULL DEFAULT 'TEACHER';
ALTER TABLE "certificates" ADD COLUMN IF NOT EXISTS "learnerType" TEXT NOT NULL DEFAULT 'TEACHER';
ALTER TABLE "certificates" ADD COLUMN IF NOT EXISTS "trainerName" TEXT;
ALTER TABLE "certificates" ADD COLUMN IF NOT EXISTS "trainerTitle" TEXT;

-- Index for the learner-category filter used by directories/statistics
-- (cheap, non-unique; safe to re-create).
CREATE INDEX IF NOT EXISTS "users_learnerCategory_idx" ON "users"("learnerCategory");