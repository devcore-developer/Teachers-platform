import { db } from "@/lib/db";

import type { ItCoordinatorContext } from "@/lib/auth/dev-admin";
import {
  computeTeacherAssignmentStatus,
  TEACHER_ASSIGNMENT_STATUS_LABELS,
  type TeacherAssignmentStatus,
  type TeacherAssignmentStatusResult,
} from "@/lib/assignments/status";
import { validatedBranchManagerName } from "@/lib/certificates/signatory";
import { supervisorEligibleForBranch } from "@/lib/branches/service";
import { issuePasswordResetToken } from "@/lib/auth/one-time-tokens";
import {
  buildPasswordResetEmail,
  defaultMailSender,
  type MailSender,
} from "@/lib/mail/mailer";
import {
  itAssignTeacherSchema,
  itRecoverySchema,
  itRemoveTeacherSchema,
  itTeacherQuerySchema,
  IT_PAGE_SIZE,
  zodUsersFieldErrors,
  type ItServiceResult,
} from "@/lib/validation/it";

/* ------------------------------------------------------------------ */
/* IT_COORDINATOR service — the coordinator's ENTIRE world.             */
/*                                                                      */
/* Exactly two capabilities, both enforced server-side:                 */
/*   1. Teacher ↔ supervisor assignments (assign / transfer / remove)   */
/*      for the coordinator's OWN school;                               */
/*   2. Teacher account recovery: issues the SAME single-use expiring   */
/*      password-reset token used by the public flow (hash-only at      */
/*      rest, 1h expiry, atomic single use) and emails it to the        */
/*      teacher's own address through the existing mail provider.       */
/*                                                                      */
/* Security contract:                                                   */
/*   - schoolId comes from the session context, never from the client;  */
/*   - no password is ever displayed, generated or logged — the link    */
/*     goes ONLY to the teacher's own email (never mailto:);            */
/*   - durable per-teacher rate limit (tokens issued in the last hour)  */
/*     plus a per-coordinator in-process limiter (same documented       */
/*     limitations as the login rate limiter);                          */
/*   - responses never disclose whether another school's teacher exists.*/
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Shared read shapes                                                   */
/* ------------------------------------------------------------------ */

export interface ItTeacherRow {
  id: string;
  name: string;
  email: string;
  branchName: string | null;
  /** Current branch binding id (null = school-level, awaiting branch). */
  branchId: string | null;
  isActive: boolean;
  isVerified: boolean;
  /** Account created through a school self-registration link. */
  viaRegistrationLink: boolean;
  /** Self-registration date (when viaRegistrationLink). */
  registeredAt: Date;
  /** Current explicit supervisor, when assigned. */
  supervisor: { id: string; name: string } | null;
  /** Assignment audit — when the current row was last written. */
  supervisorAssignedAt: Date | null;
  /** Assignment audit — the coordinator/admin who wrote it (null for
   * legacy/imported rows; always set for IT-workspace writes). */
  supervisorAssignedBy: string | null;
  /**
   * Multi-branch feature — the Branch Manager RESOLVED through the
   * teacher's branch (teacher → branch → manager). Never stored per
   * teacher; null while the branch is unassigned or managerless.
   */
  branchManagerName: string | null;
  /**
   * Granular assignment status — computed server-side from the REAL
   * relations via the shared model (src/lib/assignments/status.ts):
   * COMPLETE | NO_BRANCH | NO_BRANCH_MANAGER | NO_SUPERVISOR.
   */
  assignmentStatus: TeacherAssignmentStatus;
  /** Arabic label resolved server-side — clients never import the model. */
  assignmentStatusLabel: string;
  /**
   * Compatibility flag (true only when the granular status is COMPLETE).
   * The granular status is the source of truth.
   */
  assignmentComplete: boolean;
}

/** A supervisor option with its branch-coverage scope (eligibility hints). */
export interface ItSupervisorOption {
  id: string;
  name: string;
  /** Covered branch ids; empty = eligible across the whole school. */
  branchIds: string[];
}

export interface ItWorkspaceData {
  rows: ItTeacherRow[];
  supervisors: ItSupervisorOption[];
  branches: { id: string; nameAr: string }[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  /** Teachers missing a branch OR a supervisor (the actionable queue). */
  awaitingCount: number;
}

export interface ItDashboardStats {
  teachersActive: number;
  supervisorsActive: number;
  assignedActive: number;
  unassignedActive: number;
  recoveryLinks24h: number;
  /** Active teachers missing ANY anchor: branch, branch manager, supervisor. */
  awaitingAssignment: number;
  /** Active teachers whose ASSIGNED branch has no valid Branch Manager. */
  teachersWithoutBranchManager: number;
}

/* ------------------------------------------------------------------ */
/* Workspace listing (assignments screen)                               */
/* ------------------------------------------------------------------ */

/**
 * Teachers of the coordinator's school with their current branch,
 * supervisor and RESOLVED branch manager, filterable by free text /
 * branch / assignment status and paginated. The school scope is FORCED
 * from the context — a tampered filter can never widen the result
 * beyond the coordinator's own school.
 *
 * Status filter semantics:
 *   ASSIGNED — has an explicit Educational Supervisor assignment;
 *   UNASSIGNED — has no explicit supervisor assignment;
 *   AWAITING  — missing a branch OR a supervisor (the actionable queue:
 *               the two-part assignment this workspace owns).
 */
export async function listItWorkspace(
  ctx: ItCoordinatorContext,
  rawQuery: unknown
): Promise<ItServiceResult<ItWorkspaceData>> {
  const parsed = itTeacherQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من معايير البحث ثم أعد المحاولة",
      fieldErrors: zodUsersFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }
  const query = parsed.data;

  const where = {
    schoolId: ctx.schoolId, // forced — never from the client
    role: "TEACHER" as const,
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q } },
            { email: { contains: query.q.toLowerCase() } },
          ],
        }
      : {}),
    ...(query.branchId ? { branchId: query.branchId } : {}),
    ...(query.status === "ASSIGNED"
      ? { teacherSupervision: { isNot: null } }
      : {}),
    ...(query.status === "UNASSIGNED"
      ? { teacherSupervision: { is: null } }
      : {}),
    // AWAITING cannot be expressed as a single WHERE branch reliably for
    // pagination, so the count + rows are filtered post-query below.
  };

  // The AWAITING status needs the full (filtered) set to count and slice
  // in memory; other statuses stay DB-paginated as before.
  const fetchAll = query.status === "AWAITING";

  const [totalRaw, teachers, supervisors, branches, coverage] = await Promise.all([
    fetchAll ? db.user.count({ where: { schoolId: ctx.schoolId, role: "TEACHER" } }) : db.user.count({ where }),
    fetchAll
      ? db.user.findMany({
          where: { schoolId: ctx.schoolId, role: "TEACHER" },
          include: {
            branch: {
              select: {
                id: true,
                schoolId: true,
                nameAr: true,
                branchManager: {
                  select: {
                    id: true,
                    name: true,
                    role: true,
                    isActive: true,
                    schoolId: true,
                  },
                },
              },
            },
            teacherSupervision: {
              include: {
                supervisor: { select: { id: true, name: true } },
                assignedBy: { select: { name: true } },
              },
            },
          },
          orderBy: { name: "asc" },
        })
      : db.user.findMany({
          where,
          include: {
            branch: {
              select: {
                id: true,
                schoolId: true,
                nameAr: true,
                branchManager: {
                  select: {
                    id: true,
                    name: true,
                    role: true,
                    isActive: true,
                    schoolId: true,
                  },
                },
              },
            },
            teacherSupervision: {
              include: {
                supervisor: { select: { id: true, name: true } },
                assignedBy: { select: { name: true } },
              },
            },
          },
          orderBy: { name: "asc" },
          skip: (query.page - 1) * IT_PAGE_SIZE,
          take: IT_PAGE_SIZE,
        }),
    db.user.findMany({
      where: {
        schoolId: ctx.schoolId,
        role: "EDUCATIONAL_SUPERVISOR",
        isActive: true,
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.branch.findMany({
      where: { schoolId: ctx.schoolId, isActive: true },
      select: { id: true, nameAr: true },
      orderBy: { createdAt: "asc" },
    }),
    db.supervisorAssignment.findMany({
      where: { schoolId: ctx.schoolId },
      select: { supervisorId: true, branchId: true },
    }),
  ]);

  /**
   * THE status verdict per teacher — one shared model over the real
   * relations (branch / validated manager / supervisor), identical to
   * what the certificates and dashboards see.
   */
  const assignmentStatusOf = (
    teacher: (typeof teachers)[number]
  ): TeacherAssignmentStatusResult =>
    computeTeacherAssignmentStatus({
      branchId: teacher.branchId,
      teacherRole: teacher.role,
      teacherSchoolId: teacher.schoolId,
      branch: teacher.branch
        ? {
            id: teacher.branch.id,
            schoolId: teacher.branch.schoolId,
            branchManager: teacher.branch.branchManager,
          }
        : null,
      hasSupervisor: teacher.teacherSupervision !== null,
    });

  const awaitingFilter = (teacher: (typeof teachers)[number]): boolean =>
    assignmentStatusOf(teacher).status !== "COMPLETE";

  const filtered = fetchAll ? teachers.filter(awaitingFilter) : teachers;
  const total = fetchAll ? filtered.length : totalRaw;
  const pageCount = Math.max(1, Math.ceil(total / IT_PAGE_SIZE));
  const pageRows = fetchAll
    ? filtered.slice((query.page - 1) * IT_PAGE_SIZE, query.page * IT_PAGE_SIZE)
    : filtered;

  // Awaiting counter — real count over the whole school (independent of
  // the current filter) so the queue badge stays honest on every page.
  const awaitingCount = fetchAll
    ? filtered.length
    : await db.user.count({
        where: {
          schoolId: ctx.schoolId,
          role: "TEACHER",
          // Missing ANY anchor — including a branch whose manager row is
          // missing, re-roled or deactivated (same rule as the validator).
          OR: [
            { branchId: null },
            {
              branch: {
                OR: [
                  { branchManager: { is: null } },
                  { branchManager: { role: { not: "BRANCH_MANAGER" } } },
                  { branchManager: { isActive: false } },
                ],
              },
            },
            { teacherSupervision: { is: null } },
          ],
        },
      });

  // Supervisors with their coverage scope so the UI can prefer eligible
  // options per branch (server re-validates eligibility on save anyway).
  const coverageBySupervisor = new Map<string, string[]>();
  for (const row of coverage) {
    const list = coverageBySupervisor.get(row.supervisorId) ?? [];
    list.push(row.branchId);
    coverageBySupervisor.set(row.supervisorId, list);
  }

  return {
    ok: true,
    data: {
      rows: pageRows.map((teacher) => {
        const assignment = assignmentStatusOf(teacher);
        return {
          id: teacher.id,
          name: teacher.name,
          email: teacher.email,
          branchName: teacher.branch?.nameAr ?? null,
          branchId: teacher.branchId,
          isActive: teacher.isActive,
          isVerified: teacher.emailVerifiedAt !== null,
          viaRegistrationLink: teacher.registrationLinkId !== null,
          registeredAt: teacher.createdAt,
          supervisor: teacher.teacherSupervision?.supervisor ?? null,
          supervisorAssignedAt: teacher.teacherSupervision?.updatedAt ?? null,
          supervisorAssignedBy: teacher.teacherSupervision?.assignedBy?.name ?? null,
          branchManagerName: assignment.branchManagerName,
          // Compatibility flag — the granular status is the source of truth.
          assignmentComplete: assignment.status === "COMPLETE",
          assignmentStatus: assignment.status,
          assignmentStatusLabel: TEACHER_ASSIGNMENT_STATUS_LABELS[assignment.status],
        };
      }),
      supervisors: supervisors.map((supervisor) => ({
        id: supervisor.id,
        name: supervisor.name,
        branchIds: coverageBySupervisor.get(supervisor.id) ?? [],
      })),
      branches,
      total,
      page: Math.min(query.page, pageCount),
      pageCount,
      pageSize: IT_PAGE_SIZE,
      awaitingCount,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Assign / transfer / remove                                           */
/* ------------------------------------------------------------------ */

/**
 * Assign (or transfer) a teacher to BOTH organizational anchors in one
 * transaction: a branch AND an Educational Supervisor. Every id is
 * re-validated against the coordinator's OWN school:
 *   - the teacher must be a TEACHER of the school;
 *   - the branch must be an ACTIVE branch of the school;
 *   - the supervisor must be an ACTIVE EDUCATIONAL_SUPERVISOR of the
 *     school AND eligible for the branch per the existing organizational
 *     rule (explicit coverage when coverage rows exist — see
 *     supervisorEligibleForBranch in the branches service).
 * The previous supervisor row (unique per teacher) is replaced, so the
 * former supervisor loses explicit access immediately. The Branch
 * Manager is NEVER written here — it is derived through the branch
 * (teacher → branch → branch.branchManager), so reassigning a branch
 * re-resolves the manager automatically with no redundant copies.
 *
 * Returns the resolved branch manager name so the UI can show the
 * organizational chain the assignment produced (or null when the branch
 * has no manager yet — handled honestly, never fabricated).
 */
export async function assignItTeacher(
  ctx: ItCoordinatorContext,
  raw: unknown
): Promise<
  ItServiceResult<{
    teacherId: string;
    branchId: string;
    supervisorId: string;
    branchManagerName: string | null;
  }>
> {
  const parsed = itAssignTeacherSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodUsersFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }
  const input = parsed.data;

  const [teacher, supervisor, branch] = await Promise.all([
    db.user.findUnique({ where: { id: input.teacherId } }),
    db.user.findUnique({ where: { id: input.supervisorId } }),
    db.branch.findUnique({ where: { id: input.branchId } }),
  ]);

  if (!teacher || teacher.role !== "TEACHER" || teacher.schoolId !== ctx.schoolId) {
    return {
      ok: false,
      message: "المعلم غير موجود داخل مدرستك — العملية مرفوضة",
      code: "NOT_FOUND",
    };
  }
  if (
    !branch ||
    branch.schoolId !== ctx.schoolId ||
    !branch.isActive
  ) {
    return {
      ok: false,
      message: "الفرع المختار غير متاح داخل مدرستك — العملية مرفوضة",
      fieldErrors: { branchId: "اختر فرعًا نشطًا من فروع مدرستك" },
      code: "NOT_FOUND",
    };
  }
  if (
    !supervisor ||
    supervisor.role !== "EDUCATIONAL_SUPERVISOR" ||
    supervisor.schoolId !== ctx.schoolId
  ) {
    return {
      ok: false,
      message: "المشرف المختار غير موجود داخل مدرستك — العملية مرفوضة",
      fieldErrors: { supervisorId: "اختر مشرفًا من مشرفي مدرستك" },
      code: "NOT_FOUND",
    };
  }
  if (!supervisor.isActive) {
    return {
      ok: false,
      message: "حساب المشرف المختار موقوف — اختر مشرفًا نشطًا",
      fieldErrors: { supervisorId: "اختر مشرفًا نشطًا" },
      code: "FORBIDDEN",
    };
  }

  // Existing organizational eligibility rule — same-school + coverage.
  const eligible = await supervisorEligibleForBranch(
    supervisor.id,
    ctx.schoolId,
    branch.id
  );
  if (!eligible) {
    return {
      ok: false,
      message:
        "المشرف المختار غير ممنوح تغطية هذا الفرع وفق تنظيم المدرسة — اختر مشرفًا مؤهلًا",
      fieldErrors: { supervisorId: "المشرف غير مؤهل لهذا الفرع" },
      code: "FORBIDDEN",
    };
  }

  await db.$transaction(async (tx) => {
    await tx.teacherSupervisorAssignment.deleteMany({
      where: { teacherId: teacher.id, schoolId: ctx.schoolId },
    });
    await tx.teacherSupervisorAssignment.create({
      data: {
        teacherId: teacher.id,
        supervisorId: supervisor.id,
        schoolId: ctx.schoolId,
        // Assignment audit — who performed this assignment.
        assignedById: ctx.id,
      },
    });
    // The branch binding lives on the teacher row (single source of the
    // branch relationship — the manager derives from it, never copied).
    await tx.user.update({
      where: { id: teacher.id },
      data: { branchId: branch.id },
    });
  });

  // Resolved through the branch and validated by THE shared rule —
  // identical to what the certificates will print for this teacher
  // (active BRANCH_MANAGER of the branch's own school; never fabricated).
  let branchManagerName: string | null = null;
  if (branch.branchManagerId) {
    const manager = await db.user.findUnique({
      where: { id: branch.branchManagerId },
      select: { id: true, name: true, role: true, isActive: true, schoolId: true },
    });
    branchManagerName = validatedBranchManagerName({
      teacher: {
        role: teacher.role,
        schoolId: teacher.schoolId,
        branch: {
          id: branch.id,
          schoolId: branch.schoolId,
          branchManager: manager,
        },
      },
    });
  }

  return {
    ok: true,
    data: {
      teacherId: teacher.id,
      branchId: branch.id,
      supervisorId: supervisor.id,
      branchManagerName,
    },
  };
}

/** Remove a teacher's current supervisor (idempotent, school-checked). */
export async function removeItTeacherSupervisor(
  ctx: ItCoordinatorContext,
  raw: unknown
): Promise<ItServiceResult<{ teacherId: string }>> {
  const parsed = itRemoveTeacherSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodUsersFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const teacher = await db.user.findUnique({
    where: { id: parsed.data.teacherId },
  });
  if (!teacher || teacher.schoolId !== ctx.schoolId) {
    return {
      ok: false,
      message: "المعلم غير موجود داخل مدرستك — العملية مرفوضة",
      code: "NOT_FOUND",
    };
  }

  await db.teacherSupervisorAssignment.deleteMany({
    where: { teacherId: teacher.id, schoolId: ctx.schoolId },
  });

  return { ok: true, data: { teacherId: teacher.id } };
}

/* ------------------------------------------------------------------ */
/* Account recovery                                                     */
/* ------------------------------------------------------------------ */

export interface ItRecoveryOutcome {
  /** Honest delivery flag — false means the provider failed/unconfigured. */
  emailSent: boolean;
  /** Masked target address (e.g. a***@domain) — never the token/link. */
  maskedEmail: string;
}

const RECOVERY_TTL_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_LINKS_PER_TEACHER_PER_HOUR = 3;
const MAX_LINKS_PER_COORDINATOR_PER_HOUR = 20;

/** Reset-link URL builder — same shape as the public forgot-password flow. */
function passwordResetUrl(appBaseUrl: string, rawToken: string): string {
  return `${appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

/** a***@domain — enough for the coordinator to confirm the target. */
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "•••";
  const head = local.slice(0, 1);
  return `${head}${"•".repeat(Math.min(3, Math.max(1, local.length - 1)))}@${domain}`;
}

/**
 * Per-coordinator in-process limiter (defense in depth on top of the
 * durable per-teacher cap). Documented limitations mirror the login
 * limiter: counters reset on restart and are not shared across
 * instances; the durable per-teacher cap below always applies.
 */
const coordinatorIssuance = new Map<string, number[]>();

function coordinatorRateLimited(coordinatorId: string): boolean {
  const now = Date.now();
  const recent = (coordinatorIssuance.get(coordinatorId) ?? []).filter(
    (t) => now - t < RECOVERY_TTL_WINDOW_MS
  );
  coordinatorIssuance.set(coordinatorId, recent);
  return recent.length >= MAX_LINKS_PER_COORDINATOR_PER_HOUR;
}

function recordCoordinatorIssuance(coordinatorId: string): void {
  const recent = coordinatorIssuance.get(coordinatorId) ?? [];
  recent.push(Date.now());
  coordinatorIssuance.set(coordinatorId, recent);
}

/**
 * Issue a recovery link for ONE teacher of the coordinator's school.
 * The raw token is NEVER returned, displayed or logged — it travels
 * exclusively inside the email sent to the teacher's own address via
 * the platform's existing mail provider.
 */
export async function issueItRecoveryLink(
  ctx: ItCoordinatorContext,
  raw: unknown,
  deps: { appBaseUrl: string; mailer?: MailSender }
): Promise<ItServiceResult<ItRecoveryOutcome>> {
  const parsed = itRecoverySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodUsersFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  if (coordinatorRateLimited(ctx.id)) {
    return {
      ok: false,
      message: "لقد أرسلت العديد من روابط الاستعادة خلال الساعة الأخيرة — حاول لاحقًا",
      code: "RATE_LIMITED",
    };
  }

  const teacher = await db.user.findUnique({
    where: { id: parsed.data.teacherId },
  });

  if (!teacher || teacher.role !== "TEACHER" || teacher.schoolId !== ctx.schoolId) {
    return {
      ok: false,
      message: "المعلم غير موجود داخل مدرستك — العملية مرفوضة",
      code: "NOT_FOUND",
    };
  }
  if (!teacher.isActive) {
    return {
      ok: false,
      message: "حساب هذا المعلم موقوف — تفعيل الحساب يتم من إدارة المدرسة أولًا",
      code: "FORBIDDEN",
    };
  }

  // Durable rate limit — tokens actually issued for this account in the
  // last hour (each issuance also voids previous unused tokens, so this
  // window reflects real recovery pressure).
  const since = new Date(Date.now() - RECOVERY_TTL_WINDOW_MS);
  const recentLinks = await db.passwordResetToken.count({
    where: { userId: teacher.id, createdAt: { gte: since } },
  });
  if (recentLinks >= MAX_LINKS_PER_TEACHER_PER_HOUR) {
    return {
      ok: false,
      message:
        "تم إرسال عدة روابط استعادة لهذا الحساب خلال الساعة الأخيرة — انتظر قليلًا قبل إعادة المحاولة",
      code: "RATE_LIMITED",
    };
  }

  // Same pipeline as the public forgot-password flow: 256-bit token,
  // SHA-256 hash stored, 1h expiry, atomic single use.
  const rawToken = await issuePasswordResetToken(teacher.id);
  recordCoordinatorIssuance(ctx.id);

  const mailer = deps.mailer ?? defaultMailSender;
  const sent = await mailer({
    to: teacher.email,
    ...buildPasswordResetEmail(
      teacher.name,
      passwordResetUrl(deps.appBaseUrl, rawToken)
    ),
  });

  return {
    ok: true,
    data: { emailSent: sent.ok, maskedEmail: maskEmail(teacher.email) },
  };
}

/* ------------------------------------------------------------------ */
/* Dashboard statistics (real counts, own school only)                  */
/* ------------------------------------------------------------------ */

/** Real, school-scoped counters for the IT coordinator dashboard. */
export async function getItDashboardStats(
  schoolId: string
): Promise<ItDashboardStats> {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    teachersActive,
    supervisorsActive,
    assignedActive,
    recoveryLinks24h,
    awaitingAssignment,
    teachersWithoutBranchManager,
  ] = await Promise.all([
      db.user.count({
        where: { schoolId, role: "TEACHER", isActive: true },
      }),
      db.user.count({
        where: {
          schoolId,
          role: "EDUCATIONAL_SUPERVISOR",
          isActive: true,
        },
      }),
      db.teacherSupervisorAssignment.count({
        where: { schoolId, teacher: { isActive: true } },
      }),
      db.passwordResetToken.count({
        where: {
          createdAt: { gte: since24h },
          user: { schoolId, role: "TEACHER" },
        },
      }),
      // Teachers missing ANY anchor — branch, branch manager (missing,
      // re-roled or deactivated) or supervisor — the assignment queue.
      db.user.count({
        where: {
          schoolId,
          role: "TEACHER",
          isActive: true,
          OR: [
            { branchId: null },
            {
              branch: {
                OR: [
                  { branchManager: { is: null } },
                  { branchManager: { role: { not: "BRANCH_MANAGER" } } },
                  { branchManager: { isActive: false } },
                ],
              },
            },
            { teacherSupervision: { is: null } },
          ],
        },
      }),
      // Teachers on an ASSIGNED branch whose branch has no valid Branch
      // Manager — exactly the population whose certificates degrade to
      // the honest missing-signature placeholder until one is assigned.
      db.user.count({
        where: {
          schoolId,
          role: "TEACHER",
          isActive: true,
          branchId: { not: null },
          branch: {
            OR: [
              { branchManager: { is: null } },
              { branchManager: { role: { not: "BRANCH_MANAGER" } } },
              { branchManager: { isActive: false } },
            ],
          },
        },
      }),
    ]);

  return {
    teachersActive,
    supervisorsActive,
    assignedActive,
    unassignedActive: Math.max(0, teachersActive - assignedActive),
    recoveryLinks24h,
    awaitingAssignment,
    teachersWithoutBranchManager,
  };
}
