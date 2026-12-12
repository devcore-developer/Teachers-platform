import {
  validatedBranchManagerName,
  type BranchManagerProjection,
} from "@/lib/certificates/signatory";

/* ------------------------------------------------------------------ */
/* Teacher ASSIGNMENT status — the ONE model, computed from the REAL    */
/* database relations (never stale flags, never client input):          */
/*                                                                      */
/*     branch      ← User.branchId  (the IT coordinator's binding)      */
/*     manager     ← User.branch → Branch.branchManagerId               */
/*                   validated by the SAME shared rule the certificate  */
/*                   issuance gate / sheet / verification use           */
/*     supervisor  ← TeacherSupervisorAssignment (unique per teacher)   */
/*                                                                      */
/* Precedence (the actionable gap shown first):                         */
/*   NO_BRANCH → NO_BRANCH_MANAGER → NO_SUPERVISOR → COMPLETE           */
/*                                                                      */
/* «بانتظار الإسناد» is now reserved for teachers missing ANY of the    */
/* three anchors; a teacher with branch + valid manager + supervisor    */
/* can never appear as awaiting assignment anywhere.                    */
/* ------------------------------------------------------------------ */

export type TeacherAssignmentStatus =
  | "COMPLETE"
  | "NO_BRANCH"
  | "NO_BRANCH_MANAGER"
  | "NO_SUPERVISOR";

/** Arabic labels resolved SERVER-SIDE — clients never import this model. */
export const TEACHER_ASSIGNMENT_STATUS_LABELS: Record<
  TeacherAssignmentStatus,
  string
> = {
  COMPLETE: "إسناد كامل",
  NO_BRANCH: "بانتظار إسناد فرع",
  NO_BRANCH_MANAGER: "الفرع مسند — بانتظار مدير الفرع",
  NO_SUPERVISOR: "بانتظار إسناد المشرف التربوي",
};

export interface TeacherAssignmentStatusInput {
  /** The teacher's assigned branch (User.branchId) — null = no branch. */
  branchId: string | null;
  teacherRole: string;
  teacherSchoolId: string | null;
  /** The included branch row + its manager projection (may be null). */
  branch: {
    id: string;
    schoolId: string | null;
    branchManager: BranchManagerProjection | null;
  } | null;
  /** Whether an explicit supervisor assignment row exists. */
  hasSupervisor: boolean;
}

export interface TeacherAssignmentStatusResult {
  status: TeacherAssignmentStatus;
  /** Validated manager name — null when missing/invalid (never fabricated). */
  branchManagerName: string | null;
  branchManagerValid: boolean;
}

/**
 * The ONE status computation every consumer shares (IT workspace rows +
 * counters, dashboards). Pure — works on already-included row data, so
 * every caller sees the SAME verdict for the SAME relations.
 */
export function computeTeacherAssignmentStatus(
  input: TeacherAssignmentStatusInput
): TeacherAssignmentStatusResult {
  // 1) Branch dimension — the physical anchor comes first.
  if (!input.branchId || !input.branch) {
    return {
      status: "NO_BRANCH",
      branchManagerName: null,
      branchManagerValid: false,
    };
  }

  // 2) Manager dimension — THE shared validator (active BRANCH_MANAGER
  //    of the branch's own school; never the General Manager, never
  //    another branch's manager, never a fabricated name).
  const branchManagerName = validatedBranchManagerName({
    teacher: {
      role: input.teacherRole,
      schoolId: input.teacherSchoolId,
      branch: input.branch,
    },
  });

  // 3) Manager-missing outranks supervisor-missing: it is what BLOCKS
  //    certificate signatures, so it surfaces first in the queue.
  if (branchManagerName === null) {
    return {
      status: "NO_BRANCH_MANAGER",
      branchManagerName: null,
      branchManagerValid: false,
    };
  }

  // 4) Supervisor dimension.
  if (!input.hasSupervisor) {
    return {
      status: "NO_SUPERVISOR",
      branchManagerName,
      branchManagerValid: true,
    };
  }

  return {
    status: "COMPLETE",
    branchManagerName,
    branchManagerValid: true,
  };
}