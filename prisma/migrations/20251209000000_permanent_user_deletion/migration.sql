-- Permanent user account deletion — schema enablement.
--
-- Goal: `db.user.delete` must PHYSICALLY remove the account row (no
-- soft-deletion left behind, the unique email is released immediately)
-- WITHOUT cascade-destroying institutional history (certificates,
-- courses, assessments, attempts, surveys, follow-ups, attachments).
--
-- Strategy per relation to User:
--   * Institutional/history records  -> FK becomes NULLABLE with
--     `ON DELETE SET NULL` (record survives its author/participant).
--   * Personal/ephemeral records     -> already `ON DELETE CASCADE`
--     (sessions-adjacent tokens, enrollments, progress, attempts'
--     children, messages, notifications, growth events) — no change.
--
-- Snapshots: `certificates.holderName` / `certificates.issuedByName`
-- keep the printed identity valid after the referenced user row is
-- gone. The UPDATE statements below backfill them from the live users
-- table BEFORE the first deletion can ever run.
--
-- IDEMPOTENT FORM: every ADD uses IF NOT EXISTS, every DROP uses
-- IF EXISTS and every ADD CONSTRAINT is guarded against
-- duplicate_object. Safe to re-run against a database where some of
-- these changes already landed (db push / hotfix drift); the final
-- schema state is identical either way.

-- DropForeignKey
ALTER TABLE "training_programs" DROP CONSTRAINT IF EXISTS "training_programs_createdById_fkey";

-- DropForeignKey
ALTER TABLE "courses" DROP CONSTRAINT IF EXISTS "courses_createdById_fkey";

-- DropForeignKey
ALTER TABLE "attachments" DROP CONSTRAINT IF EXISTS "attachments_uploadedById_fkey";

-- DropForeignKey
ALTER TABLE "assessments" DROP CONSTRAINT IF EXISTS "assessments_createdById_fkey";

-- DropForeignKey
ALTER TABLE "assessment_attempts" DROP CONSTRAINT IF EXISTS "assessment_attempts_userId_fkey";

-- DropForeignKey
ALTER TABLE "assignments" DROP CONSTRAINT IF EXISTS "assignments_createdById_fkey";

-- DropForeignKey
ALTER TABLE "assignment_submissions" DROP CONSTRAINT IF EXISTS "assignment_submissions_teacherId_fkey";

-- DropForeignKey
ALTER TABLE "certificates" DROP CONSTRAINT IF EXISTS "certificates_teacherId_fkey";

-- DropForeignKey
ALTER TABLE "certificates" DROP CONSTRAINT IF EXISTS "certificates_issuedById_fkey";

-- DropForeignKey
ALTER TABLE "surveys" DROP CONSTRAINT IF EXISTS "surveys_ownerUserId_fkey";

-- DropForeignKey
ALTER TABLE "follow_ups" DROP CONSTRAINT IF EXISTS "follow_ups_teacherId_fkey";

-- DropForeignKey
ALTER TABLE "follow_ups" DROP CONSTRAINT IF EXISTS "follow_ups_supervisorId_fkey";

-- DropForeignKey
ALTER TABLE "follow_ups" DROP CONSTRAINT IF EXISTS "follow_ups_createdById_fkey";

-- AlterTable
ALTER TABLE "training_programs" ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "courses" ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "attachments" ALTER COLUMN "uploadedById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "assessments" ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "assessment_attempts" ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "assignments" ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "assignment_submissions" ALTER COLUMN "teacherId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "certificates" ADD COLUMN IF NOT EXISTS "holderName" TEXT,
ADD COLUMN IF NOT EXISTS "issuedByName" TEXT,
ALTER COLUMN "teacherId" DROP NOT NULL,
ALTER COLUMN "issuedById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "surveys" ALTER COLUMN "ownerUserId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "follow_ups" ALTER COLUMN "teacherId" DROP NOT NULL,
ALTER COLUMN "supervisorId" DROP NOT NULL,
ALTER COLUMN "createdById" DROP NOT NULL;

-- BackfillSnapshot
-- Snapshot the certified teacher's display name onto every existing
-- certificate, BEFORE any account deletion can null the FK. After this
-- backfill, public certificate verification keeps resolving the holder's
-- name even when the account row is physically deleted.
UPDATE "certificates" c
SET "holderName" = u."name"
FROM "users" u
WHERE c."teacherId" = u."id" AND c."holderName" IS NULL;

-- BackfillSnapshot
-- Snapshot the issuing actor's display name (same survival guarantee
-- for the issuance audit after the issuer's account is deleted).
UPDATE "certificates" c
SET "issuedByName" = u."name"
FROM "users" u
WHERE c."issuedById" = u."id" AND c."issuedByName" IS NULL;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "training_programs" ADD CONSTRAINT "training_programs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "courses" ADD CONSTRAINT "courses_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "assessments" ADD CONSTRAINT "assessments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "assignments" ADD CONSTRAINT "assignments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "certificates" ADD CONSTRAINT "certificates_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "surveys" ADD CONSTRAINT "surveys_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;