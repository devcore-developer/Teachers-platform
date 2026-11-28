import { db } from "@/lib/db";

import type { BranchManagerContext } from "@/lib/auth/dev-admin";
import {
  gendersCsvLabels,
  stagesCsvLabels,
} from "@/lib/validation/schools";

/* ------------------------------------------------------------------ */
/* BRANCH_MANAGER service — the branch manager's ENTIRE world.          */
/*                                                                      */
/* Read/monitor capabilities ONLY, structurally confined to the ONE     */
/* branch bound to the manager's account (User.branchId, resolved from  */
/* the DB session — never from the client):                             */
/*   1. Branch dashboard: real branch-scoped counters + rosters;         */
/*   2. Branch users: teachers + educational supervisors of the branch. */
/*                                                                      */
/* The role can NEVER create/modify branches (that lives behind the     */
/* AdminContext in schools/service.ts) and never sees another branch's  */
/* or another school's data: every query below pins BOTH schoolId and   */
/* branchId to the context values.                                      */
/* ------------------------------------------------------------------ */

/* ----------------------- Supervisor eligibility -------------------- */

/**
 * The EXISTING organizational eligibility rule for a supervisor over a
 * branch, shared by the IT assignment flow and the branch views:
 *   1. The supervisor must belong to the same school and be ACTIVE;
 *   2. When the supervisor has explicit branch-coverage rows
 *      (SupervisorAssignment), the target branch must be among them;
 *   3. A supervisor with NO coverage rows (legacy/unscoped) remains
 *      eligible across their own school — matching the current
 *      directory behavior (assignTeacherSupervisor) so the new IT flow
 *      never breaks existing supervisors.
 */
export async function supervisorEligibleForBranch(
  supervisorId: string,
  schoolId: string,
  branchId: string
): Promise<boolean> {
  const supervisor = await db.user.findUnique({
    where: { id: supervisorId },
    select: { id: true, role: true, schoolId: true, isActive: true },
  });
  if (
    !supervisor ||
    supervisor.role !== "EDUCATIONAL_SUPERVISOR" ||
    supervisor.schoolId !== schoolId ||
    !supervisor.isActive
  ) {
    return false;
  }

  const coverage = await db.supervisorAssignment.count({
    where: { supervisorId, schoolId },
  });
  if (coverage === 0) return true; // unscoped supervisor — school-wide eligibility

  const covered = await db.supervisorAssignment.count({
    where: { supervisorId, schoolId, branchId },
  });
  return covered > 0;
}

/* --------------------------- Branch info --------------------------- */

export interface BranchManagerBranchInfo {
  id: string;
  nameAr: string;
  nameEn: string | null;
  schoolId: string;
  schoolName: string;
  /** Arabic classification labels from the persisted CSV columns. */
  stageLabels: string[];
  genderLabels: string[];
  managerName: string | null;
  isActive: boolean;
}

/** The manager's OWN branch — re-validated against the context on every read. */
export async function getBranchForManager(
  ctx: BranchManagerContext
): Promise<BranchManagerBranchInfo | null> {
  const branch = await db.branch.findUnique({
    where: { id: ctx.branchId },
    include: {
      school: { select: { id: true, nameAr: true } },
      branchManager: { select: { name: true } },
    },
  });

  // Defense in depth: the branch must STILL belong to the manager's
  // school (guards against tampered bindings and cross-school moves).
  if (!branch || branch.schoolId !== ctx.schoolId) return null;

  return {
    id: branch.id,
    nameAr: branch.nameAr,
    nameEn: branch.nameEn,
    schoolId: branch.schoolId,
    schoolName: branch.school.nameAr,
    stageLabels: stagesCsvLabels(branch.stagesCsv),
    genderLabels: gendersCsvLabels(branch.gendersCsv),
    managerName: branch.branchManager?.name ?? null,
    isActive: branch.isActive,
  };
}

/* -------------------------- Branch metrics ------------------------- */

export interface BranchDashboardStats {
  teachersTotal: number;
  teachersActive: number;
  supervisorsCount: number;
  certificatesIssued: number;
  courseCompletions: number;
  trainingHours: number;
  unassignedSupervisors: number;
}

/**
 * Real, branch-scoped counters for the branch dashboard — every count
 * pins BOTH the school and the branch to the context values, so a
 * tampered id can never widen the result beyond the manager's branch.
 */
export async function getBranchDashboardStats(
  ctx: BranchManagerContext
): Promise<BranchDashboardStats> {
  const teachersTotal = await db.user.count({
    where: { schoolId: ctx.schoolId, branchId: ctx.branchId, role: "TEACHER" },
  });
  const teachersActive = await db.user.count({
    where: {
      schoolId: ctx.schoolId,
      branchId: ctx.branchId,
      role: "TEACHER",
      isActive: true,
    },
  });
  const supervisorsCount = await db.supervisorAssignment.count({
    where: { schoolId: ctx.schoolId, branchId: ctx.branchId },
  });

  const branchTeacherWhere = {
    schoolId: ctx.schoolId,
    branchId: ctx.branchId,
    role: "TEACHER" as const,
  };

  const [certificatesIssued, completions, hoursAgg] = await Promise.all([
    db.certificate.count({
      where: { schoolId: ctx.schoolId, status: "ISSUED", teacher: branchTeacherWhere },
    }),
    db.courseCompletion.count({
      where: { user: branchTeacherWhere },
    }),
    db.courseCompletion.aggregate({
      where: { user: branchTeacherWhere },
      _sum: { hours: true },
    }),
  ]);

  // Teachers of the branch WITHOUT an explicit supervisor assignment —
  // the honest "awaiting supervisor" counter for the manager.
  const unassignedSupervisors = await db.user.count({
    where: {
      ...branchTeacherWhere,
      isActive: true,
      teacherSupervision: { is: null },
    },
  });

  return {
    teachersTotal,
    teachersActive,
    supervisorsCount,
    certificatesIssued,
    courseCompletions: completions,
    trainingHours: hoursAgg._sum.hours ?? 0,
    unassignedSupervisors,
  };
}

/* --------------------------- Branch rosters ------------------------ */

export interface BranchTeacherRow {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  supervisor: { id: string; name: string } | null;
}

export interface BranchSupervisorRow {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  /** Teachers of THIS branch explicitly assigned to the supervisor. */
  assignedTeachers: number;
}

export interface BranchUsersView {
  teachers: BranchTeacherRow[];
  supervisors: BranchSupervisorRow[];
}

/**
 * The branch's users — TEACHERS bound to the branch + EDUCATIONAL
 * SUPERVISORS with coverage over it. School AND branch are forced from
 * the context; cross-branch or cross-school rows can never appear.
 */
export async function getBranchUsers(ctx: BranchManagerContext): Promise<BranchUsersView> {
  const teachers = await db.user.findMany({
    where: {
      schoolId: ctx.schoolId,
      branchId: ctx.branchId,
      role: "TEACHER",
    },
    include: {
      teacherSupervision: {
        include: { supervisor: { select: { id: true, name: true } } },
      },
    },
    orderBy: { name: "asc" },
  });

  const coverageRows = await db.supervisorAssignment.findMany({
    where: { schoolId: ctx.schoolId, branchId: ctx.branchId },
    include: { supervisor: { select: { id: true, name: true, email: true, isActive: true } } },
    orderBy: { createdAt: "asc" },
  });

  const supervisors: BranchSupervisorRow[] = await Promise.all(
    coverageRows
      .filter((row) => row.supervisor)
      .map(async (row) => ({
        id: row.supervisor.id,
        name: row.supervisor.name,
        email: row.supervisor.email,
        isActive: row.supervisor.isActive,
        assignedTeachers: await db.teacherSupervisorAssignment.count({
          where: {
            supervisorId: row.supervisor.id,
            schoolId: ctx.schoolId,
            teacher: { branchId: ctx.branchId },
          },
        }),
      }))
  );

  return {
    teachers: teachers.map((teacher) => ({
      id: teacher.id,
      name: teacher.name,
      email: teacher.email,
      isActive: teacher.isActive,
      supervisor: teacher.teacherSupervision?.supervisor ?? null,
    })),
    supervisors,
  };
}