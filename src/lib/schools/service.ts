import { Prisma } from "@prisma/client";

import {
  requireAdminContext,
  schoolScopeError,
  type AdminContext,
} from "@/lib/auth/dev-admin";
import { db } from "@/lib/db";
import {
  createBranchSchema,
  createSchoolSchema,
  gendersToCsv,
  normalizeName,
  resolveSlug,
  stagesToCsv,
  updateBranchSchema,
  updateSchoolSchema,
  zodFieldErrors,
  type BranchGender,
  type BranchStage,
  type ServiceResult,
} from "@/lib/validation/schools";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type SchoolWithBranchCount = Prisma.SchoolGetPayload<{
  include: { _count: { select: { branches: true } } };
}>;

export type SchoolDetail = Prisma.SchoolGetPayload<{
  include: { branches: { include: { branchManager: { select: { name: true } } } } };
}>;

export interface SchoolsMetrics {
  totalSchools: number;
  activeSchools: number;
  inactiveSchools: number;
  totalBranches: number;
}

/* ------------------------------------------------------------------ */
/* Queries (read-side)                                                 */
/* ------------------------------------------------------------------ */

/** All schools with their branch counts, newest first. */
export async function listSchools(): Promise<SchoolWithBranchCount[]> {
  return db.school.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { branches: true } } },
  });
}

/** One school with its branches (incl. each branch's manager) — or null. */
export async function getSchoolDetail(id: string): Promise<SchoolDetail | null> {
  if (!id) return null;
  return db.school.findUnique({
    where: { id },
    include: {
      branches: {
        orderBy: { createdAt: "asc" },
        include: { branchManager: { select: { name: true } } },
      },
    },
  });
}

/** Platform-level school & branch metrics computed from persisted data. */
export async function getSchoolsMetrics(): Promise<SchoolsMetrics> {
  const [totalSchools, activeSchools, totalBranches] = await Promise.all([
    db.school.count(),
    db.school.count({ where: { isActive: true } }),
    db.branch.count(),
  ]);

  return {
    totalSchools,
    activeSchools,
    inactiveSchools: totalSchools - activeSchools,
    totalBranches,
  };
}

/** Branch metrics scoped to ONE school — office-manager dashboard. */
export async function getSchoolMetricsForSchool(
  schoolId: string
): Promise<{
  schoolName: string;
  totalBranches: number;
  activeBranches: number;
  inactiveBranches: number;
  teachersCount: number;
} | null> {
  const school = await db.school.findUnique({ where: { id: schoolId } });
  if (!school) return null;

  const [totalBranches, activeBranches, teachersCount] = await Promise.all([
    db.branch.count({ where: { schoolId } }),
    db.branch.count({ where: { schoolId, isActive: true } }),
    db.user.count({ where: { schoolId, role: "TEACHER" } }),
  ]);

  return {
    schoolName: school.nameAr,
    totalBranches,
    activeBranches,
    inactiveBranches: totalBranches - activeBranches,
    teachersCount,
  };
}

/* ------------------------------------------------------------------ */
/* Mutations (write-side) — every write requires the admin context     */
/* and re-validates ownership on the server. No client-trusted ids.    */
/* ------------------------------------------------------------------ */

function handleUniqueViolation(error: unknown): ServiceResult<never> | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = Array.isArray(error.meta?.target)
      ? error.meta.target.join(",")
      : String(error.meta?.target ?? "");
    if (target.includes("slug")) {
      return {
        ok: false,
        message: "الرابط المختصر مستخدم بالفعل لمدرسة أخرى — اختر رابطًا مختلفًا",
        fieldErrors: { slug: "الرابط المختصر مستخدم بالفعل" },
        code: "DUPLICATE_SLUG",
      };
    }
    if (target.includes("nameNorm")) {
      return {
        ok: false,
        message: "يوجد فرع بنفس الاسم في هذه المدرسة بالفعل",
        fieldErrors: { nameAr: "اسم الفرع مستخدم بالفعل في هذه المدرسة" },
        code: "DUPLICATE_BRANCH",
      };
    }
  }
  return null;
}

/* ----------------------------- Schools ---------------------------- */

export async function createSchool(
  raw: unknown,
  actor?: AdminContext
): Promise<ServiceResult<SchoolWithBranchCount>> {
  const ctx = actor ?? (await requireAdminContext());
  if (ctx.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      message: "إنشاء المدارس متاح لمدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  const parsed = createSchoolSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const input = parsed.data;
  const slug = resolveSlug(input.slug, input.nameEn);

  try {
    const school = await db.school.create({
      data: {
        nameAr: input.nameAr,
        nameEn: input.nameEn ?? null,
        slug,
        logoUrl: input.logoUrl ?? null,
        brandColor: input.brandColor ?? "#1D5BD6",
        isActive: input.isActive,
      },
      include: { _count: { select: { branches: true } } },
    });
    return { ok: true, data: school };
  } catch (error) {
    const unique = handleUniqueViolation(error);
    if (unique) return unique;
    return { ok: false, message: "تعذر إنشاء المدرسة — حدث خطأ غير متوقع" };
  }
}

export async function updateSchool(
  raw: unknown,
  actor?: AdminContext
): Promise<ServiceResult<SchoolWithBranchCount>> {
  const ctx = actor ?? (await requireAdminContext());
  if (ctx.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      message: "تعديل بيانات المدرسة متاح لمدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  const parsed = updateSchoolSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const input = parsed.data;
  const existing = await db.school.findUnique({ where: { id: input.id } });
  if (!existing) {
    return { ok: false, message: "المدرسة غير موجودة", code: "NOT_FOUND" };
  }

  // Keep the existing slug when the field is left empty.
  const slug = input.slug ? input.slug : existing.slug;

  try {
    const school = await db.school.update({
      where: { id: input.id },
      data: {
        nameAr: input.nameAr,
        nameEn: input.nameEn ?? null,
        slug,
        logoUrl: input.logoUrl ?? null,
        brandColor: input.brandColor ?? "#1D5BD6",
      },
      include: { _count: { select: { branches: true } } },
    });
    return { ok: true, data: school };
  } catch (error) {
    const unique = handleUniqueViolation(error);
    if (unique) return unique;
    return { ok: false, message: "تعذر تحديث بيانات المدرسة — حدث خطأ غير متوقع" };
  }
}

/**
 * Deactivate/activate a school. Permanent deletion is intentionally not
 * offered: schools may own branches (and, in later phases, teachers,
 * programs and certificates) — deactivation preserves history and
 * referential integrity.
 */
export async function setSchoolActive(
  schoolId: string,
  isActive: boolean,
  actor?: AdminContext
): Promise<ServiceResult<SchoolWithBranchCount>> {
  const ctx = actor ?? (await requireAdminContext());
  if (ctx.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      message: "تغيير حالة المدرسة متاح لمدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  if (!schoolId) {
    return { ok: false, message: "معرّف المدرسة مطلوب", code: "VALIDATION_ERROR" };
  }

  try {
    const school = await db.school.update({
      where: { id: schoolId },
      data: { isActive },
      include: { _count: { select: { branches: true } } },
    });
    return { ok: true, data: school };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return { ok: false, message: "المدرسة غير موجودة", code: "NOT_FOUND" };
    }
    return { ok: false, message: "تعذر تغيير حالة المدرسة — حدث خطأ غير متوقع" };
  }
}

/**
 * The ACTIVE BRANCH_MANAGER accounts of ONE school — the manager
 * picklist in the branch-management dialog (school-scoped read).
 */
export async function listBranchManagersOfSchool(schoolId: string) {
  return db.user.findMany({
    where: { schoolId, role: "BRANCH_MANAGER", isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/**
 * Multi-branch — the READ-ONLY branch register of ONE school for the
 * school manager's "الفروع" module. The schoolId ALWAYS comes from the
 * server-side session (never from a client payload), so a manager can
 * never see another school's branches. Each row carries its assigned
 * branch manager (nullable) and its LIVE active-teacher count (derived
 * through User.branchId at read time — never stored, never fabricated).
 */
export async function listBranchesOfSchool(schoolId: string) {
  const [branches, teacherCounts] = await Promise.all([
    db.branch.findMany({
      where: { schoolId },
      orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
      include: { branchManager: { select: { id: true, name: true } } },
    }),
    db.user.groupBy({
      by: ["branchId"],
      where: {
        schoolId,
        role: "TEACHER",
        isActive: true,
        branchId: { not: null },
      },
      _count: { _all: true },
    }),
  ]);

  const teachersByBranch = new Map(
    teacherCounts.map((row) => [row.branchId, row._count._all])
  );

  return branches.map((branch) => ({
    id: branch.id,
    nameAr: branch.nameAr,
    nameEn: branch.nameEn,
    stagesCsv: branch.stagesCsv,
    gendersCsv: branch.gendersCsv,
    branchManagerId: branch.branchManagerId,
    branchManagerName: branch.branchManager?.name ?? null,
    isActive: branch.isActive,
    teachersCount: teachersByBranch.get(branch.id) ?? 0,
  }));
}

/* ----------------------------- Branches --------------------------- */

/**
 * Merge the multi-select stages checklist with the legacy single-stage
 * field and require at least ONE stage. The legacy `stage` field is kept
 * in the schema for backward compatibility with older callers; when both
 * arrive, the checklist wins and the legacy value is merged in.
 * Returns an Arabic field error when the result is empty.
 */
function resolveStages(
  input: { stages?: BranchStage[]; stage?: BranchStage }
): { stages: BranchStage[]; error?: string } {
  const merged = [...(input.stages ?? [])];
  if (input.stage && !merged.includes(input.stage)) merged.push(input.stage);
  if (merged.length === 0) {
    return { stages: [], error: "اختر مرحلة تعليمية واحدة على الأقل للفرع" };
  }
  return { stages: merged };
}

/**
 * Create a branch. The school must exist (never trust a client-provided
 * school id) and the branch name must be unique within that school.
 * Classifications arrive as MULTI-SELECT lists (stages 1..3, genders
 * 0..2) and persist as canonical CSV columns; the legacy `stage` column
 * stays in sync (first stage) for existing readers.
 */
export async function createBranch(
  raw: unknown,
  actor?: AdminContext
): Promise<ServiceResult<Prisma.BranchGetPayload<{ include: { school: true } }>>>
{
  const ctx = actor ?? (await requireAdminContext());

  const parsed = createBranchSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const input = parsed.data;

  // Tenant isolation: office managers may only manage their own school.
  const scope = schoolScopeError(ctx, input.schoolId);
  if (scope) return scope;

  const stages = resolveStages(input);
  if (stages.error) {
    return {
      ok: false,
      message: stages.error,
      fieldErrors: { stages: stages.error },
      code: "VALIDATION_ERROR",
    };
  }

  const school = await db.school.findUnique({ where: { id: input.schoolId } });
  if (!school) {
    return {
      ok: false,
      message: "المدرسة المحددة غير موجودة — لا يمكن إنشاء فرع لمدرسة غير موجودة",
      code: "RELATION_ERROR",
    };
  }

  const nameNorm = normalizeName(input.nameAr);
  const duplicate = await db.branch.findFirst({
    where: { schoolId: input.schoolId, nameNorm },
  });
  if (duplicate) {
    return {
      ok: false,
      message: "يوجد فرع بنفس الاسم في هذه المدرسة بالفعل",
      fieldErrors: { nameAr: "اسم الفرع مستخدم بالفعل في هذه المدرسة" },
      code: "DUPLICATE_BRANCH",
    };
  }

  // Optional branch manager — must be a BRANCH_MANAGER of THIS school.
  if (input.branchManagerId) {
    const managerError = await branchManagerAssignmentError(
      input.branchManagerId,
      input.schoolId
    );
    if (managerError) return managerError;
  }

  try {
    const branch = await db.branch.create({
      data: {
        schoolId: input.schoolId,
        nameAr: input.nameAr,
        nameEn: input.nameEn ?? null,
        nameNorm,
        stage: stages.stages[0],
        stagesCsv: stagesToCsv(stages.stages),
        gendersCsv: gendersToCsv(input.genders),
        branchManagerId: input.branchManagerId ?? null,
        isActive: input.isActive,
      },
      include: { school: true },
    });
    // Keep the manager's home branch consistent with the managed branch.
    if (input.branchManagerId) {
      await db.user.update({
        where: { id: input.branchManagerId },
        data: { branchId: branch.id },
      });
    }
    return { ok: true, data: branch };
  } catch (error) {
    const unique = handleUniqueViolation(error);
    if (unique) return unique;
    return { ok: false, message: "تعذر إنشاء الفرع — حدث خطأ غير متوقع" };
  }
}

/**
 * Update a branch. Validates that the branch exists AND belongs to the
 * school passed by the caller — cross-school access is rejected with an
 * explicit error, never silently scoped. Classifications are multi-select
 * (stages 1..3 + genders 0..2) persisted as CSV; branch-manager updates
 * follow the "absent = keep, empty = clear, id = assign" contract and
 * run in a transaction with the manager's home-branch consistency write.
 */
export async function updateBranch(
  raw: unknown,
  actor?: AdminContext
): Promise<ServiceResult<Prisma.BranchGetPayload<{ include: { school: true } }>>> {
  const ctx = actor ?? (await requireAdminContext());

  const parsed = updateBranchSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const input = parsed.data;

  // Tenant isolation: cross-school branch access is rejected here even
  // if the (schoolId, branchId) pair happens to be consistent.
  const scope = schoolScopeError(ctx, input.schoolId);
  if (scope) return scope;

  const branch = await db.branch.findUnique({ where: { id: input.branchId } });
  if (!branch) {
    return { ok: false, message: "الفرع غير موجود", code: "NOT_FOUND" };
  }
  if (branch.schoolId !== input.schoolId) {
    return {
      ok: false,
      message: "الفرع لا ينتمي إلى هذه المدرسة — تم رفض العملية",
      code: "RELATION_ERROR",
    };
  }

  const stages = resolveStages(input);
  if (stages.error) {
    return {
      ok: false,
      message: stages.error,
      fieldErrors: { stages: stages.error },
      code: "VALIDATION_ERROR",
    };
  }

  const nameNorm = normalizeName(input.nameAr);
  const duplicate = await db.branch.findFirst({
    where: { schoolId: input.schoolId, nameNorm, id: { not: input.branchId } },
  });
  if (duplicate) {
    return {
      ok: false,
      message: "يوجد فرع بنفس الاسم في هذه المدرسة بالفعل",
      fieldErrors: { nameAr: "اسم الفرع مستخدم بالفعل في هذه المدرسة" },
      code: "DUPLICATE_BRANCH",
    };
  }

  // Branch manager semantics: undefined = keep; "" = clear; id = assign.
  let managerUpdate: string | null | undefined;
  if (input.branchManagerId === undefined) {
    managerUpdate = undefined;
  } else if (input.branchManagerId === "") {
    managerUpdate = null;
  } else {
    const managerError = await branchManagerAssignmentError(
      input.branchManagerId,
      input.schoolId
    );
    if (managerError) return managerError;
    managerUpdate = input.branchManagerId;
  }

  try {
    const updated = await db.$transaction(async (tx) => {
      // Re-point the manager's home branch + release any branch they
      // previously managed so the (branch ↔ manager) pair stays 1:1.
      if (managerUpdate !== undefined) {
        if (managerUpdate) {
          await tx.branch.updateMany({
            where: { branchManagerId: managerUpdate, id: { not: branch.id } },
            data: { branchManagerId: null },
          });
        }
        const currentManagerId = branch.branchManagerId;
        if (currentManagerId && currentManagerId !== managerUpdate) {
          await tx.user.updateMany({
            where: { id: currentManagerId, branchId: branch.id },
            data: { branchId: null },
          });
        }
      }
      const row = await tx.branch.update({
        where: { id: input.branchId },
        data: {
          nameAr: input.nameAr,
          nameEn: input.nameEn ?? null,
          nameNorm,
          stage: stages.stages[0],
          stagesCsv: stagesToCsv(stages.stages),
          gendersCsv: gendersToCsv(input.genders),
          ...(managerUpdate !== undefined
            ? { branchManagerId: managerUpdate }
            : {}),
        },
        include: { school: true },
      });
      if (managerUpdate) {
        await tx.user.update({
          where: { id: managerUpdate },
          data: { branchId: branch.id },
        });
      }
      return row;
    });
    return { ok: true, data: updated };
  } catch (error) {
    const unique = handleUniqueViolation(error);
    if (unique) return unique;
    return { ok: false, message: "تعذر تحديث الفرع — حدث خطأ غير متوقع" };
  }
}

/**
 * Shared validation for a branch-manager assignment target: the user
 * must exist, be a BRANCH_MANAGER, and belong to the target school.
 * Cross-school or wrong-role assignments are rejected explicitly.
 */
async function branchManagerAssignmentError(
  managerUserId: string,
  schoolId: string
): Promise<ServiceResult<never> | null> {
  const manager = await db.user.findUnique({
    where: { id: managerUserId },
    select: { id: true, role: true, schoolId: true },
  });
  if (!manager || manager.role !== "BRANCH_MANAGER" || manager.schoolId !== schoolId) {
    return {
      ok: false,
      message: "مدير الفرع المختار غير صالح — اختر حساب مدير الفرع تابعًا لنفس المدرسة",
      fieldErrors: { branchManagerId: "اختر مدير الفرع من حسابات هذه المدرسة" },
      code: "RELATION_ERROR",
    };
  }
  return null;
}

/**
 * Assign (or clear) a branch's BRANCH_MANAGER — dedicated action used by
 * the school-manager UI. Transactional with the manager's home-branch
 * consistency: the manager's branchId points at THIS branch and any
 * branch they previously managed is released (one branch per manager).
 */
export async function setBranchManager(
  schoolId: string,
  branchId: string,
  managerUserId: string | null,
  actor?: AdminContext
): Promise<ServiceResult<Prisma.BranchGetPayload<{ include: { school: true } }>>> {
  const ctx = actor ?? (await requireAdminContext());

  if (!schoolId || !branchId) {
    return {
      ok: false,
      message: "معرّفا المدرسة والفرع مطلوبان",
      code: "VALIDATION_ERROR",
    };
  }

  const scope = schoolScopeError(ctx, schoolId);
  if (scope) return scope;

  const branch = await db.branch.findUnique({ where: { id: branchId } });
  if (!branch) {
    return { ok: false, message: "الفرع غير موجود", code: "NOT_FOUND" };
  }
  if (branch.schoolId !== schoolId) {
    return {
      ok: false,
      message: "الفرع لا ينتمي إلى هذه المدرسة — تم رفض العملية",
      code: "RELATION_ERROR",
    };
  }

  if (managerUserId) {
    const managerError = await branchManagerAssignmentError(managerUserId, schoolId);
    if (managerError) return managerError;
  }

  const updated = await db.$transaction(async (tx) => {
    if (managerUserId) {
      await tx.branch.updateMany({
        where: { branchManagerId: managerUserId, id: { not: branch.id } },
        data: { branchManagerId: null },
      });
    }
    const currentManagerId = branch.branchManagerId;
    if (currentManagerId && currentManagerId !== managerUserId) {
      await tx.user.updateMany({
        where: { id: currentManagerId, branchId: branch.id },
        data: { branchId: null },
      });
    }
    const row = await tx.branch.update({
      where: { id: branch.id },
      data: { branchManagerId: managerUserId },
      include: { school: true },
    });
    if (managerUserId) {
      await tx.user.update({
        where: { id: managerUserId },
        data: { branchId: branch.id },
      });
    }
    return row;
  });

  return { ok: true, data: updated };
}

/**
 * Activate/deactivate a branch with full school-ownership validation —
 * the same cross-school guard as updateBranch.
 */
export async function setBranchActive(
  schoolId: string,
  branchId: string,
  isActive: boolean,
  actor?: AdminContext
): Promise<ServiceResult<Prisma.BranchGetPayload<{ include: { school: true } }>>> {
  const ctx = actor ?? (await requireAdminContext());

  if (!schoolId || !branchId) {
    return {
      ok: false,
      message: "معرّفا المدرسة والفرع مطلوبان",
      code: "VALIDATION_ERROR",
    };
  }

  const scope = schoolScopeError(ctx, schoolId);
  if (scope) return scope;

  const branch = await db.branch.findUnique({ where: { id: branchId } });
  if (!branch) {
    return { ok: false, message: "الفرع غير موجود", code: "NOT_FOUND" };
  }
  if (branch.schoolId !== schoolId) {
    return {
      ok: false,
      message: "الفرع لا ينتمي إلى هذه المدرسة — تم رفض العملية",
      code: "RELATION_ERROR",
    };
  }

  const updated = await db.branch.update({
    where: { id: branchId },
    data: { isActive },
    include: { school: true },
  });
  return { ok: true, data: updated };
}

/* ------------------------------------------------------------------ */
/* School certificate settings — optional General Manager signature     */
/* ------------------------------------------------------------------ */

/**
 * Toggle the school-level showGeneralManagerOnCertificates setting —
 * whether certificates ISSUED while enabled additionally snapshot the
 * school's General Manager («المدير العام») as a separate signature.
 *
 * Authorization (deliberate, per the certificate-signature spec — NOT
 * the branding convention): only the SCHOOL_MANAGER of the school may
 * change it; SUPER_ADMIN may manage it because the existing platform
 * convention already grants SUPER_ADMIN per-school management (school
 * branding, deletion). Every other role fails closed. The actor ALWAYS
 * comes from the session (or an injected test actor) — never from a
 * client payload; a SCHOOL_MANAGER pointing at another tenant is a hard
 * rejection.
 *
 * The setting is evaluated at ISSUANCE time by the certificate flows —
 * toggling it here never rewrites previously issued certificates.
 */
export async function setGeneralManagerCertificateSetting(
  schoolId: string,
  enabled: boolean,
  actor?: AdminContext
): Promise<ServiceResult<{ showGeneralManagerOnCertificates: boolean }>> {
  const ctx = actor ?? (await requireAdminContext());

  if (ctx.role !== "SCHOOL_MANAGER" && ctx.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      message: "إدارة هذا الإعداد متاحة للمدير العام فقط",
      code: "FORBIDDEN",
    };
  }

  if (!schoolId) {
    return { ok: false, message: "معرّف المدرسة مطلوب", code: "VALIDATION_ERROR" };
  }

  // Tenant fence — SCHOOL_MANAGER is confined to its own school
  // (structural: the school id comes from the session, never the
  // payload, so a foreign tenant id can never be self-granted).
  if (ctx.role === "SCHOOL_MANAGER") {
    if (!ctx.schoolId) {
      return { ok: false, message: "النطاق المدرسي غير محدد", code: "FORBIDDEN" };
    }
    if (ctx.schoolId !== schoolId) {
      return {
        ok: false,
        message: "لا تملك صلاحية تعديل إعدادات مدرسة أخرى",
        code: "FORBIDDEN",
      };
    }
  }

  try {
    const school = await db.school.update({
      where: { id: schoolId },
      data: { showGeneralManagerOnCertificates: enabled },
      select: { showGeneralManagerOnCertificates: true },
    });
    return { ok: true, data: school };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return { ok: false, message: "المدرسة غير موجودة", code: "NOT_FOUND" };
    }
    return { ok: false, message: "تعذر حفظ الإعداد — أعد المحاولة" };
  }
}