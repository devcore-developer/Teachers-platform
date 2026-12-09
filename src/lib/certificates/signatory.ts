import { db } from "@/lib/db";

/* ------------------------------------------------------------------ */
/* Certificate signatory resolution (Part 3) — THE single rule.         */
/*                                                                      */
/* The printed signature NAME on every certificate output path          */
/* (issue flow, detail/preview, printable sheet / PDF, public           */
/* verification) is the Branch Manager of the teacher's ASSIGNED        */
/* BRANCH:                                                              */
/*                                                                      */
/*     teacher → branch (User.branchId) → Branch.branchManagerId        */
/*                                                                      */
/* The printed TITLE beneath that name is always «مدير المدرسة» — a      */
/* document wording that deliberately differs from the signer's         */
/* platform role label («مدير الفرع»).                                  */
/*                                                                      */
/* Hard rules (enforced here — the ONLY place):                         */
/*   1. The manager must be the manager of the teacher's OWN branch     */
/*      (structural: the traversal can never reach another branch).     */
/*   2. The manager must be ACTIVE and hold the BRANCH_MANAGER role.    */
/*   3. The manager must belong to the branch's school, and the branch  */
/*      to the teacher's school (and, when known, the certificate's     */
/*      school) — a cross-school manager is NEVER displayed.            */
/*   4. The SCHOOL_MANAGER (المدير العام) is NEVER substituted as a      */
/*      fallback, and no name is ever fabricated. When the teacher has  */
/*      no branch, or the branch has no (valid) manager, the resolution */
/*      is EXPLICITLY null and every consumer degrades honestly         */
/*      (placeholder on the sheet, signature omitted on verification).  */
/*                                                                      */
/* Everything goes through the same validator so no view can diverge.   */
/* ------------------------------------------------------------------ */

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

/** Projection of the teacher row (branch + its manager included). */
export interface TeacherBranchProjection {
  role: string;
  schoolId: string | null;
  branch: {
    id: string;
    schoolId: string | null;
    branchManager: BranchManagerProjection | null;
  } | null;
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
  const branch = input.teacher?.branch ?? null;
  if (!branch) return null;

  const manager = branch.branchManager;
  if (!manager) return null;

  // Active BRANCH_MANAGER only — a deactivated, re-roled or deleted
  // manager (row gone → FK SetNull → manager null) never signs.
  if (!manager.isActive || manager.role !== "BRANCH_MANAGER") return null;

  // School fences — manager and branch must live in the same school as
  // the teacher, and (when known) the certificate's own school.
  const branchSchoolId = branch.schoolId;
  if (!branchSchoolId) return null;
  if (manager.schoolId !== branchSchoolId) return null;
  if (input.teacher?.schoolId && input.teacher.schoolId !== branchSchoolId) {
    return null;
  }
  if (
    input.certificateSchoolId != null &&
    input.certificateSchoolId !== branchSchoolId
  ) {
    return null;
  }

  return manager.name;
}

/** The select shape that feeds validatedBranchManagerName. */
export const teacherBranchSignatorySelect = {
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
} as const;

/**
 * Resolve the certificate signatory for ONE teacher — live server-side
 * read through the teacher's assigned branch (teacher → branch →
 * branchManagerId), validated by the single rule above.
 *
 * Used by BOTH issuance flows (manual issue + auto-issue) as the
 * issuance gate — no valid Branch Manager means issuance is BLOCKED
 * with an explicit administrative message (no fabricated signature,
 * no silent fallback to the General Manager) — and by the public
 * verification page, which must display the same signature logic as
 * the printed sheet.
 *
 * Returns null when the teacher has no branch, or the branch has no
 * valid Branch Manager — callers must handle the missing data
 * explicitly.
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
  if (!name || !teacher.branch?.branchManager) return null;

  return {
    userId: teacher.branch.branchManager.id,
    name,
    title: SCHOOL_SIGNATORY_TITLE,
  };
}

/* ------------------------------------------------------------------ */
/* School signatory (issuance-time snapshot — a DIFFERENT concept)      */
/*                                                                      */
/* certificates/service.ts calls resolveSchoolSignatory(SCHOOL_ID) at   */
/* issuance time and stores { name, title } on the certificate row as   */
/* the signatory snapshot: the active SCHOOL_MANAGER (المدير العام) of  */
/* the ISSUING school who documents the issuance. Historical rows keep  */
/* whatever snapshot was taken when THEY were issued.                   */
/*                                                                      */
/* This is NOT the printed branch-manager signature — that one lives in */
/* resolveTeacherBranchSignatory / validatedBranchManagerName above     */
/* (teacher → assigned branch → branchManagerId, resolved live per      */
/* view). Two distinct concepts, two distinct resolvers, zero overlap.  */
/*                                                                      */
/* Rules: same-school only (structural fence via the where clause),     */
/* ACTIVE role SCHOOL_MANAGER, non-empty display name — otherwise null, */
/* and the issuance gate BLOCKS with an explicit administrative message */
/* (no fabricated names, no cross-school manager, no fallback).         */
/* ------------------------------------------------------------------ */
export async function resolveSchoolSignatory(
  schoolId: string
): Promise<SchoolSignatory | null> {
  if (!schoolId) return null;

  const manager = await db.user.findFirst({
    where: { schoolId, role: "SCHOOL_MANAGER", isActive: true },
    select: { id: true, name: true },
  });
  if (!manager) return null;

  const name = manager.name?.trim() ?? "";
  if (!name) return null;

  return {
    userId: manager.id,
    name,
    title: SCHOOL_SIGNATORY_TITLE,
  };
}