-- Direct teacher → Branch Manager assignment (simplified BM workflow).
--
-- Branch selection is now OPTIONAL at Branch Manager creation, so a
-- manager may exist WITHOUT any branch and the old signatory chain
-- teacher → branch → Branch.branchManagerId can no longer be relied on.
-- The IT workspace instead assigns the teacher DIRECTLY to an eligible
-- BRANCH_MANAGER of the same school, and the certificate signatory
-- resolves through this direct relation.
--
-- Shape: a single nullable self-FK on "users" — the same precedent as
-- the teacher's home branch (users.branchId). One current manager per
-- teacher; ON DELETE SET NULL releases the assignment (never the
-- teacher row) when the manager's account is deleted.
--
-- Purely ADDITIVE migration: no backfill, no row rewrites, no data
-- removal. Every existing teacher starts NULL and keeps working;
-- historical certificates snapshot their signatory at issuance and are
-- never rewritten (the snapshots are audit-only and never printed).

-- AddColumn
ALTER TABLE "users" ADD COLUMN "branchManagerId" TEXT;

-- CreateIndex
CREATE INDEX "users_branchManagerId_idx" ON "users"("branchManagerId");

-- AddForeignKey (self-FK — deleting or de-roling a manager releases the
-- teachers' assignment via SetNull; teacher and branch rows survive)
ALTER TABLE "users" ADD CONSTRAINT "users_branchManagerId_fkey" FOREIGN KEY ("branchManagerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;