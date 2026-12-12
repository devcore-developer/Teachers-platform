import { db } from "@/lib/db";

import type { ItCoordinatorContext } from "@/lib/auth/dev-admin";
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
/*   1. Teacher organizational assignments (assign / transfer / remove) */
/*      — Educational Supervisor + DIRECT Branch Manager, own school;   */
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
   * Simplified BM workflow — the Branch Manager ASSIGNED DIRECTLY to the
   * teacher by this workspace (users.branchManagerId — no branch hop).
   * The teacher's home branch above stays an independent fact.
   */
  branchManager: { id: string; name: string } | null;
  /** True when BOTH organizational anchors are set (supervisor + manager). */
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
  /** Eligible Branch Manager options — active BRANCH_MANAGERs of the school. */
  branchManagers: { id: string; name: string }[];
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
  /** Teachers missing a supervisor OR a Branch Manager assignment. */
  awaitingAssignment: number;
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
 *   AWAITING  — missing a supervisor OR a direct Branch Manager
 *               assignment (the actionable queue this workspace owns;
 *               the teacher's home branch is NOT part of this queue).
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

  const [totalRaw, teachers, supervisors, branchManagers, branches, coverage] = await Promise.all([
    fetchAll ? db.user.count({ where: { schoolId: ctx.schoolId, role: "TEACHER" } }) : db.user.count({ where }),
    fetchAll
      ? db.user.findMany({
          where: { schoolId: ctx.schoolId, role: "TEACHER" },
          include: {
            branch: { select: { id: true, nameAr: true } },
            branchManager: { select: { id: true, name: true } },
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
            branch: { select: { id: true, nameAr: true } },
            branchManager: { select: { id: true, name: true } },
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
    db.user.findMany({
      where: {
        schoolId: ctx.schoolId,
        role: "BRANCH_MANAGER",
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

  const awaitingFilter = (teacher: (typeof teachers)[number]): boolean =>
    teacher.branchManager === null || teacher.teacherSupervision === null;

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
          OR: [{ branchManagerId: null }, { teacherSupervision: { is: null } }],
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
      rows: pageRows.map((teacher) => ({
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
        branchManager: teacher.branchManager ?? null,
        assignmentComplete: teacher.branchManager !== null && teacher.teacherSupervision !== null,
      })),
      supervisors: supervisors.map((supervisor) => ({
        id: supervisor.id,
        name: supervisor.name,
        branchIds: coverageBySupervisor.get(supervisor.id) ?? [],
      })),
      branchManagers,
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
 * transaction — an Educational Supervisor AND a Branch Manager, both
 * assigned DIRECTLY. Every id is re-validated against the coordinator's
 * OWN school:
 *   - the teacher must be a TEACHER of the school;
 *   - the supervisor must be an ACTIVE EDUCATIONAL_SUPERVISOR of the
 *     school (the existing school-level authorization rule — role,
 *     school fence and active state; the per-branch coverage check no
 *     longer applies because this workflow never picks a branch);
 *   - the branch manager must be an ACTIVE BRANCH_MANAGER of the same
 *     school (a foreign school's manager is NEVER accepted — the
 *     school fence).
 * The previous supervisor row (unique per teacher) is replaced, so the
 * former supervisor loses explicit access immediately. The Branch
 * Manager binding is the teacher's DIRECT relation
 * (users.branchManagerId) — replacing it re-resolves the certificate
 * signatory automatically with no redundant copies. The teacher's home
 * branch (users.branchId) is NOT touched here: branch information
 * stays independent of this workflow.
 *
 * Returns the assigned manager's name so the UI can confirm the chain
 * the assignment produced.
 */
export async function assignItTeacher(
  ctx: ItCoordinatorContext,
  raw: unknown
): Promise<
  ItServiceResult<{
    teacherId: string;
    supervisorId: string;
    branchManagerId: string;
    branchManagerName: string;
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

  const [teacher, supervisor, branchManager] = await Promise.all([
    db.user.findUnique({ where: { id: input.teacherId } }),
    db.user.findUnique({ where: { id: input.supervisorId } }),
    db.user.findUnique({ where: { id: input.branchManagerId } }),
  ]);

  if (!teacher || teacher.role !== "TEACHER" || teacher.schoolId !== ctx.schoolId) {
    return {
      ok: false,
      message: "المعلم غير موجود داخل مدرستك — العملية مرفوضة",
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
  if (
    !branchManager ||
    branchManager.role !== "BRANCH_MANAGER" ||
    branchManager.schoolId !== ctx.schoolId
  ) {
    return {
      ok: false,
      message: "مدير الفرع المختار غير موجود داخل مدرستك — العملية مرفوضة",
      fieldErrors: { branchManagerId: "اختر مدير فرع من مديري مدرستك" },
      code: "NOT_FOUND",
    };
  }
  if (!branchManager.isActive) {
    return {
      ok: false,
      message: "حساب مدير الفرع المختار موقوف — اختر مديرًا نشطًا",
      fieldErrors: { branchManagerId: "اختر مدير فرع نشطًا" },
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
    // The Branch Manager binding is the teacher's DIRECT relation — the
    // certificate signatory and the dashboards read it from here. The
    // teacher's home branch is never written by this workflow.
    await tx.user.update({
      where: { id: teacher.id },
      data: { branchManagerId: branchManager.id },
    });
  });

  return {
    ok: true,
    data: {
      teacherId: teacher.id,
      supervisorId: supervisor.id,
      branchManagerId: branchManager.id,
      branchManagerName: branchManager.name,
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

/** Remove a teacher's direct Branch Manager (idempotent, school-checked). */
export async function removeItTeacherBranchManager(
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

  await db.user.updateMany({
    where: { id: teacher.id, schoolId: ctx.schoolId },
    data: { branchManagerId: null },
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

  const [teachersActive, supervisorsActive, assignedActive, recoveryLinks24h, awaitingAssignment] =
    await Promise.all([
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
      // Teachers missing a supervisor OR a direct Branch Manager — the
      // assignment queue (branch info is not part of this queue).
      db.user.count({
        where: {
          schoolId,
          role: "TEACHER",
          isActive: true,
          OR: [{ branchManagerId: null }, { teacherSupervision: { is: null } }],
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
  };
}