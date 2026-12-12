#!/usr/bin/env node
/**
 * Repair legacy certificate signatory snapshots (schoolSignatoryName /
 * schoolSignatoryTitle) for certificates whose stored snapshot is a
 * PLACEHOLDER or EMPTY, using the teacher's CURRENT branch → manager
 * relationship (the Part 3 rule).
 *
 * SAFE BY DESIGN:
 *   - NEVER deletes, never touches ids / certificateNumber /
 *     verificationCode / issuedAt / status / criteria → QR codes and
 *     verification URLs stay valid; no duplicates are created.
 *   - Default is a DRY RUN (report only). Writing requires --apply.
 *   - A stored REAL name is never overwritten by default (category
 *     MISMATCH is report-only; add --include-mismatch to repair it too).
 *   - Cross-school data can never leak: the validator fences manager,
 *     branch and teacher to the same school, and the certificate's own
 *     school is passed as an extra tenant fence.
 *   - IDEMPOTENT: re-running yields repaired=0 (all rows VALID_CURRENT).
 *
 * Usage:
 *   node scripts/repair-certificate-signatories.mjs
 *   node scripts/repair-certificate-signatories.mjs --apply
 *   node scripts/repair-certificate-signatories.mjs --apply --include-mismatch
 *   node scripts/repair-certificate-signatories.mjs --school=<schoolId>
 */
try { await import("dotenv/config"); } catch { /* env already provided */ }
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

/** The printed title — must stay «مدير المدرسة» (mirrors signatory.ts). */
const SCHOOL_SIGNATORY_TITLE = "مدير المدرسة";

/** Legacy placeholder texts that old issuance code once stored. */
const PLACEHOLDER_PATTERNS = [
  /سيتم/,
  /بعد الإسناد/,
  /لم يُسند/,
  /لم يُسَنَّد/,
  /لم يُعيَّن/,
  /غير محدد/,
];
const DASH_ONLY = /^[-—–_\s]*$/;

function isPlaceholderOrEmpty(name) {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  if (DASH_ONLY.test(trimmed)) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Mirror of validatedBranchManagerName (src/lib/certificates/signatory.ts)
 * — keep in sync: active BRANCH_MANAGER of the teacher's own branch and
 * school; the certificate's school acts as an extra tenant fence. Never
 * the General Manager, never another branch's manager, never fabricated.
 */
function validatedBranchManagerName(teacher, certificateSchoolId) {
  const branch = teacher?.branch ?? null;
  if (!branch) return null;
  const manager = branch.branchManager;
  if (!manager) return null;
  if (!manager.isActive || manager.role !== "BRANCH_MANAGER") return null;
  const branchSchoolId = branch.schoolId;
  if (!branchSchoolId) return null;
  if (manager.schoolId !== branchSchoolId) return null;
  if (teacher.schoolId && teacher.schoolId !== branchSchoolId) return null;
  if (certificateSchoolId != null && certificateSchoolId !== branchSchoolId) {
    return null;
  }
  return manager.name;
}

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const INCLUDE_MISMATCH = args.includes("--include-mismatch");
const schoolArg = args.find((arg) => arg.startsWith("--school="));
const SCHOOL_FILTER = schoolArg ? schoolArg.split("=")[1] : null;

async function main() {
  const certificates = await db.certificate.findMany({
    where: {
      teacherId: { not: null },
      ...(SCHOOL_FILTER ? { schoolId: SCHOOL_FILTER } : {}),
    },
    select: {
      id: true,
      certificateNumber: true,
      schoolId: true,
      schoolSignatoryName: true,
      schoolSignatoryTitle: true,
      teacher: {
        select: {
          id: true,
          role: true,
          schoolId: true,
          branch: {
            select: {
              id: true,
              schoolId: true,
              branchManager: {
                select: { id: true, name: true, role: true, isActive: true, schoolId: true },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const buckets = { VALID_CURRENT: [], REPAIRABLE: [], MISMATCH: [], UNRESOLVED: [] };

  for (const certificate of certificates) {
    const stored = (certificate.schoolSignatoryName ?? "").trim();
    const valid = validatedBranchManagerName(certificate.teacher, certificate.schoolId);

    if (valid === null) {
      buckets.UNRESOLVED.push(certificate);
    } else if (stored === valid) {
      buckets.VALID_CURRENT.push(certificate);
    } else if (isPlaceholderOrEmpty(certificate.schoolSignatoryName)) {
      buckets.REPAIRABLE.push({ certificate, valid });
    } else {
      buckets.MISMATCH.push({ certificate, valid, stored });
    }
  }

  console.log("=".repeat(72));
  console.log(`Scanned certificates: ${certificates.length}`);
  console.log(`  VALID_CURRENT   (snapshot already correct):        ${buckets.VALID_CURRENT.length}`);
  console.log(`  REPAIRABLE      (empty/placeholder, valid manager): ${buckets.REPAIRABLE.length}`);
  console.log(`  MISMATCH        (a real but different stored name): ${buckets.MISMATCH.length}${INCLUDE_MISMATCH ? " → will repair" : " → REPORT-ONLY (add --include-mismatch to repair)"}`);
  console.log(`  UNRESOLVED      (no valid branch manager today):    ${buckets.UNRESOLVED.length}`);
  console.log(`Mode: ${APPLY ? "APPLY" : "DRY RUN (no writes)"}`);
  console.log("=".repeat(72));

  for (const { certificate, valid } of buckets.REPAIRABLE.slice(0, 20)) {
    console.log(`  [REPAIRABLE] ${certificate.certificateNumber} → "${valid}"`);
  }
  for (const { certificate, stored, valid } of buckets.MISMATCH.slice(0, 20)) {
    console.log(`  [MISMATCH]   ${certificate.certificateNumber} stored="${stored}" → current="${valid}"`);
  }
  for (const certificate of buckets.UNRESOLVED.slice(0, 20)) {
    console.log(`  [UNRESOLVED] ${certificate.certificateNumber} (teacher branch has no valid manager)`);
  }

  if (!APPLY) {
    console.log("\nDry run complete — re-run with --apply to write the repairs.");
    return;
  }

  const targets = INCLUDE_MISMATCH
    ? [...buckets.REPAIRABLE, ...buckets.MISMATCH]
    : buckets.REPAIRABLE;

  let repaired = 0;
  for (const { certificate, valid } of targets) {
    await db.certificate.update({
      where: { id: certificate.id },
      data: { schoolSignatoryName: valid, schoolSignatoryTitle: SCHOOL_SIGNATORY_TITLE },
    });
    repaired += 1;
  }

  console.log(`\nRepaired: ${repaired} — unresolved remaining: ${buckets.UNRESOLVED.length}`);
  console.log("Next unresolved step: assign a Branch Manager to each teacher's branch, then re-run this script.");
}

main()
  .catch((error) => {
    console.error("Repair failed:", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());