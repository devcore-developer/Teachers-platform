import { db } from "@/lib/db";

/* ------------------------------------------------------------------ */
/* Certificate signatory resolution (Part 3) — THE single rule.         */
/*                                                                      */
/* The printed signature NAME on every certificate output path          */
/* (issue flow, detail/preview, printable sheet / PDF, public           */
/* verification) is the Branch Manager EXPLICITLY ASSIGNED to the       */
/* teacher:                                                             */
/*                                                                      */
/*     teacher → users.branchManagerId (the direct IT-workspace         */
/*     assignment — NO branch hop)                                      */
/*                                                                      */
/* Simplified BM workflow: branch selection is optional at Branch       */
/* Manager creation, so a manager may exist WITHOUT any branch and the  */
/* old chain (teacher → branch → Branch.branchManagerId) can no longer  */
/* be relied on. The teacher's home branch (users.branchId) stays an    */
/* independent fact; the signature follows the direct assignment only.  */
/*                                                                      */
/* The printed TITLE beneath that name is always «مدير المدرسة» — a      */
/* document wording that deliberately differs from the signer's         */
/* platform role label («مدير الفرع»).                                  */
/*                                                                      */
/* Hard rules (enforced here — the ONLY place):                         */
/*   1. The manager must be the one EXPLICITLY assigned to the teacher  */
/*      (structural: the traversal reads the teacher's own FK and can   */
/*      never reach any other manager).                                 */
/*   2. The manager must be ACTIVE and hold the BRANCH_MANAGER role.    */
/*   3. The manager must belong to the teacher's school and, when       */
/*      known, the certificate's school — a cross-school manager is     */
/*      NEVER displayed.                                                */
/*   4. The SCHOOL_MANAGER (المدير العام) is NEVER substituted as a      */
/*      fallback, and no name is ever fabricated. When the teacher has  */
/*      no assigned manager (or the assignment is invalid), the         */
/*      resolution is EXPLICITLY null and every consumer degrades       */
/*      honestly (placeholder on the sheet, signature omitted on        */
/*      verification, issuance blocked with a clear message).           */
/*                                                                      */
/* Optional General Manager ADDITIONAL signature (school-level opt-in): */
/* a school may enable showGeneralManagerOnCertificates — certificates  */
/* issued while enabled ALSO snapshot the school's own active           */
/* SCHOOL_MANAGER as a SEPARATE signature block (resolveSchoolGeneral   */
/* Manager below). This never touches rule 4: the GM never appears in   */
/* the Branch Manager position and never substitutes a missing manager. */
/*                                                                      */
/* Everything goes through the same validator so no view can diverge.   */
/* ------------------------------------------------------------------ */

import { CERT_GENERAL_MANAGER_TITLE_AR } from "@/config/certificates";

/** Official Arabic title printed beneath the signatory name. */
export const SCHOOL_SIGNATORY_TITLE = "مدير المدرسة";

export interface SchoolSignatory {
  /** The BRANCH_MANAGER user the signature was resolved from. */
  userId: string;
  /** Official display name at resolution time. */
  name: string;
  /** Always «مدير المدرسة». */
  title: string;
}

/** Projection of the branch-manager row the validator needs. */
export interface BranchManagerProjection {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  schoolId: string | null;
}

/**
 * Projection of the teacher row (role, school + direct manager).
 *
 * `branchManager` is optional ONLY for backward compatibility: some
 * older local callers (e.g. assignments/status.ts) still build the
 * literal from the legacy branch-hop shape and cannot supply it. When
 * it is absent the resolution is EXPLICITLY null — such callers must
 * include the direct assignment in their query to display a name.
 *
 * `branch` is a tolerated legacy extra in the same literal. It is
 * NEVER read here — the signature follows the direct assignment
 * (users.branchManagerId) only.
 */
export interface TeacherBranchProjection {
  role: string;
  schoolId: string | null;
  branchManager?: BranchManagerProjection | null;
  /** Legacy home-branch payload, accepted and ignored. */
  branch?: unknown;
}

/**
 * The ONE validation rule every certificate path shares. Pure — works
 * on already-included row data (getCertificateView) and backs the async
 * resolver below (issuance gate, public verification).
 *
 * Returns the manager's display name, or null when the signature data
 * is explicitly missing/invalid (never a substitute name).
 */
export function validatedBranchManagerName(input: {
  teacher: TeacherBranchProjection | null;
  /** The certificate's owning school (extra tenant fence, when known). */
  certificateSchoolId?: string | null;
}): string | null {
  const teacher = input.teacher;
  if (!teacher) return null;

  const manager = teacher.branchManager;
  if (!manager) return null;

  // Active BRANCH_MANAGER only — a deactivated, re-roled or deleted
  // manager (row gone → FK SetNull → manager null) never signs.
  if (!manager.isActive || manager.role !== "BRANCH_MANAGER") return null;

  // School fences — the assigned manager must live in the teacher's
  // school and (when known) the certificate's own school. The direct
  // FK cannot express school equality, so the service layer enforced
  // it on every write; this re-check closes the gap for legacy rows.
  const teacherSchoolId = teacher.schoolId;
  if (!teacherSchoolId) return null;
  if (manager.schoolId !== teacherSchoolId) return null;
  if (
    input.certificateSchoolId != null &&
    input.certificateSchoolId !== teacherSchoolId
  ) {
    return null;
  }

  return manager.name;
}

/** The select shape that feeds validatedBranchManagerName. */
export const teacherBranchSignatorySelect = {
  role: true,
  schoolId: true,
  branchManager: {
    select: { id: true, name: true, role: true, isActive: true, schoolId: true },
  },
} as const;

/**
 * Resolve the certificate signatory for ONE teacher — live server-side
 * read through the teacher's DIRECT Branch Manager assignment
 * (teacher → users.branchManagerId), validated by the single rule
 * above.
 *
 * Used by BOTH issuance flows (manual issue + auto-issue) as the
 * issuance gate — no valid Branch Manager means issuance is BLOCKED
 * with an explicit administrative message (no fabricated signature,
 * no silent fallback to the General Manager) — and by the public
 * verification page, which must display the same signature logic as
 * the printed sheet.
 *
 * Returns null when the teacher has no assigned Branch Manager —
 * callers must handle the missing data explicitly.
 */
export async function resolveTeacherBranchSignatory(
  teacherId: string,
  certificateSchoolId?: string | null
): Promise<SchoolSignatory | null> {
  if (!teacherId) return null;

  const teacher = await db.user.findUnique({
    where: { id: teacherId },
    select: teacherBranchSignatorySelect,
  });
  if (!teacher) return null;

  const name = validatedBranchManagerName({
    teacher,
    certificateSchoolId,
  });
  if (!name || !teacher.branchManager) return null;

  return {
    userId: teacher.branchManager.id,
    name,
    title: SCHOOL_SIGNATORY_TITLE,
  };
}

export interface SchoolGeneralManagerSignatory {
  /** The SCHOOL_MANAGER user the signature was resolved from. */
  userId: string;
  /** Official display name at resolution time. */
  name: string;
  /** Always «المدير العام». */
  title: string;
}

/**
 * Resolve the school's General Manager («المدير العام») — the ACTIVE
 * SCHOOL_MANAGER user OF THIS SCHOOL ONLY, for the OPTIONAL additional
 * certificate signature (school-level showGeneralManagerOnCertificates
 * setting, evaluated at ISSUANCE time by the caller).
 *
 * Same-school fence: the lookup filters on the school id, so another
 * school's manager can never leak in. Never a fallback for the Branch
 * Manager rule above — a null here simply means the additional block is
 * not printed. When a school holds several active SCHOOL_MANAGER rows,
 * the EARLIEST-CREATED one is chosen deterministically so every output
 * path resolves the same name.
 *
 * Returns null when the school has no active named General Manager —
 * callers must degrade honestly (no signature block rendered).
 */
export async function resolveSchoolGeneralManager(
  schoolId: string
): Promise<SchoolGeneralManagerSignatory | null> {
  if (!schoolId) return null;

  const gm = await db.user.findFirst({
    where: {
      schoolId,
      role: "SCHOOL_MANAGER",
      isActive: true,
      name: { not: "" },
    },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  if (!gm) return null;

  return {
    userId: gm.id,
    name: gm.name,
    title: CERT_GENERAL_MANAGER_TITLE_AR,
  };
}