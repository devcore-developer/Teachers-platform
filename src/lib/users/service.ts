import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import type { AdminContext } from "@/lib/auth/dev-admin";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "@/lib/auth/password";
import {
  consumeEmailVerificationToken,
  consumePasswordResetToken,
  issueEmailVerificationToken,
  issuePasswordResetToken,
} from "@/lib/auth/one-time-tokens";
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
  defaultMailSender,
  type MailSender,
} from "@/lib/mail/mailer";
import {
  createOfficeManagerSchema,
  normalizeEmail,
  passwordResetSchema,
  teacherRegistrationSchema,
  zodAuthFieldErrors,
  type AuthResult,
} from "@/lib/validation/auth";
import { resolveRegistrationToken } from "@/lib/registration-links/service";

/* ------------------------------------------------------------------ */
/* User & account service layer.                                        */
/*                                                                      */
/* Every rule the phase spec mandates lives HERE (server-side), not in  */
/* forms: school validation for self-registration, forced TEACHER role, */
/* duplicate-email suppression without existence disclosure, single-use */
/* tokens, inactive-account handling, and role-escalation guards.       */
/* Server actions are thin wrappers; UI never enforces security.        */
/*                                                                      */
/* IMMEDIATE ACTIVATION POLICY (task 1): email verification is no       */
/* longer required anywhere in the teacher lifecycle. New self-         */
/* registrations are created ACTIVE and pre-verified, and legacy        */
/* accounts created before this change are healed transparently at      */
/* their next sign-in attempt (see authenticateCredentials).            */
/* ------------------------------------------------------------------ */

export type SafeAccount = Omit<
  Prisma.UserGetPayload<{ include: { school: { select: { id: true; nameAr: true } } } }>,
  "passwordHash"
>;

function toSafeUser(user: Prisma.UserGetPayload<{
  include: { school: { select: { id: true, nameAr: true } } };
}>) {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

/** Build an absolute URL from a base that actions derive from headers. */
function verificationUrl(appBaseUrl: string, rawToken: string): string {
  return `${appBaseUrl.replace(/\/$/, "")}/account/verify-email?token=${encodeURIComponent(rawToken)}`;
}

function passwordResetUrl(appBaseUrl: string, rawToken: string): string {
  return `${appBaseUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

/* ------------------------------------------------------------------ */
/* Teacher self-registration                                            */
/* ------------------------------------------------------------------ */

export type RegisterTeacherResult =
  | {
      ok: true;
      /** "duplicate_suppressed" never reveals account existence. */
      status: "created" | "duplicate_suppressed";
      emailSent: boolean;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string>; code?: string };

export interface RegisterTeacherDeps {
  /** Base URL (from request headers); kept for signature stability. */
  appBaseUrl: string;
  /** Injectable sender for tests; production uses the SMTP mailer. */
  mailer?: MailSender;
}

/**
 * Self-registration for teachers via a school-specific link:
 * no roster matching, no approval gate, and the role is forced to
 * TEACHER — the input cannot choose a role. Per the immediate-activation
 * policy the account is created ACTIVE and PRE-VERIFIED: it signs in
 * right away, with no confirmation email and no waiting step.
 */
export async function registerTeacher(
  raw: unknown,
  deps: RegisterTeacherDeps
): Promise<RegisterTeacherResult> {
  const parsed = teacherRegistrationSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodAuthFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }
  const input = parsed.data;

  // Re-validate the registration context on the server — the school and
  // the link association come EXCLUSIVELY from the raw token (hashed
  // lookup; a client-supplied school id is never trusted). Revoked
  // links, expired links and inactive schools all fail closed here.
  const resolution = await resolveRegistrationToken(input.token);
  if (resolution.status !== "valid") {
    return {
      ok: false,
      message:
        resolution.status === "expired"
          ? "انتهت صلاحية رابط التسجيل — اطلب رابطًا جديدًا من مكتب التطوير في مدرستك"
          : "رابط التسجيل غير صالح أو أُغلق التسجيل لهذه المدرسة",
      code: "REGISTRATION_CLOSED",
    };
  }
  const schoolId = resolution.school.id;

  // SCHOOL-LEVEL registration by design: the account is created at the
  // school level with NO branch and NO supervisor — branch + supervisor
  // assignments belong exclusively to the IT coordinator's central
  // workspace. Any branchId arriving from a client is never trusted.

  // Duplicate prevention — normalized email + DB unique constraint.
  // The public response is IDENTICAL either way (no existence leak).
  const existing = await db.user.findUnique({ where: { email: input.email } });
  if (existing) {
    return { ok: true, status: "duplicate_suppressed", emailSent: false };
  }

  const user = await db.user.create({
    data: {
      name: input.name,
      email: input.email, // already normalized by the schema
      passwordHash: await hashPassword(input.password),
      role: "TEACHER",
      schoolId,
      // No branch, no supervisor at registration — the IT coordinator
      // completes the organizational assignment afterwards.
      branchId: null,
      // Audit link to the registration link used — powers the
      // per-link registration stats and the IT workspace flag.
      registrationLinkId: resolution.linkId,
      isActive: true,
      // Immediate activation — no email-verification gate anywhere.
      emailVerifiedAt: new Date(),
    },
  });

  // No verification email is sent — the account signs in immediately.
  return { ok: true, status: "created", emailSent: false };
}

/* ------------------------------------------------------------------ */
/* Email verification                                                   */
/* ------------------------------------------------------------------ */

export type VerifyEmailStatus = "ok" | "invalid" | "used" | "expired";

export async function verifyEmailToken(
  rawToken: string
): Promise<{ status: VerifyEmailStatus }> {
  if (!rawToken) return { status: "invalid" };
  const result = await consumeEmailVerificationToken(rawToken);
  return { status: result.status };
}

/**
 * Resend a verification email. The response is always generic — the
 * caller cannot learn whether the address belongs to an account.
 * Legacy path: retained so older screens keep compiling; the login
 * flow no longer depends on verification.
 */
export async function resendVerificationEmail(
  email: string,
  appBaseUrl: string,
  deps?: { mailer?: MailSender }
): Promise<{ ok: true }> {
  const user = await db.user.findUnique({
    where: { email: normalizeEmail(email) },
  });

  if (user && user.isActive && user.role === "TEACHER" && !user.emailVerifiedAt) {
    const rawToken = await issueEmailVerificationToken(user.id);
    const mailer = deps?.mailer ?? defaultMailSender;
    await mailer({
      to: user.email,
      ...buildVerificationEmail(user.name, verificationUrl(appBaseUrl, rawToken)),
    });
  }

  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Credentials / login                                                  */
/* ------------------------------------------------------------------ */

export type AuthFailureCode = "INVALID_CREDENTIALS" | "INACTIVE";

export type AuthenticateResult =
  | { ok: true; userId: string; tokenVersion: number }
  | { ok: false; code: AuthFailureCode; message: string };

export async function authenticateCredentials(
  email: string,
  password: string
): Promise<AuthenticateResult> {
  const user = await db.user.findUnique({
    where: { email: normalizeEmail(email) },
  });

  if (!user) {
    // Timing-equalized rejection — same cost as a real hash check.
    await verifyDummyPassword(password);
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "بيانات الدخول غير صحيحة — تحقق من البريد وكلمة المرور",
    };
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);
  if (!passwordMatches) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "بيانات الدخول غير صحيحة — تحقق من البريد وكلمة المرور",
    };
  }

  if (!user.isActive) {
    return {
      ok: false,
      code: "INACTIVE",
      message: "تم إيقاف هذا الحساب — تواصل مع إدارة المنصة أو إدارة مدرستك",
    };
  }

  // Immediate-activation policy: email verification is no longer a
  // login requirement. Accounts created BEFORE this policy (ANY role,
  // emailVerifiedAt null — e.g. early staff/BRANCH_MANAGER rows) are
  // healed transparently here on their first successful sign-in — no
  // admin action needed.
  if (!user.emailVerifiedAt) {
    await db.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date() },
    });
  }

  // Persist the last sign-in time (Phase 4) — displayed in the user
  // directory/details; never treated as a security signal.
  await db.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return { ok: true, userId: user.id, tokenVersion: user.tokenVersion };
}

/** Invalidate every existing session of a user (logout everywhere). */
export async function revokeAllSessions(userId: string): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
  });
}

/* ------------------------------------------------------------------ */
/* Password recovery                                                    */
/* ------------------------------------------------------------------ */

/**
 * Request a reset email. The response NEVER reveals account existence;
 * the reset email is only sent for real, active accounts.
 */
export async function requestPasswordReset(
  email: string,
  appBaseUrl: string,
  deps?: { mailer?: MailSender }
): Promise<{ ok: true }> {
  const user = await db.user.findUnique({
    where: { email: normalizeEmail(email) },
  });

  if (user && user.isActive) {
    const rawToken = await issuePasswordResetToken(user.id);
    const mailer = deps?.mailer ?? defaultMailSender;
    await mailer({
      to: user.email,
      ...buildPasswordResetEmail(user.name, passwordResetUrl(appBaseUrl, rawToken)),
    });
  }

  return { ok: true };
}

export type ResetPasswordResult = AuthResult<{ userId: string }>;

export async function resetPassword(raw: unknown): Promise<ResetPasswordResult> {
  const parsed = passwordResetSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodAuthFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const result = await consumePasswordResetToken(parsed.data.token, passwordHash);

  switch (result.status) {
    case "ok":
      return { ok: true, data: { userId: result.userId! } };
    case "expired":
      return {
        ok: false,
        message: "انتهت صلاحية رابط إعادة التعيين — اطلب رابطًا جديدًا",
        code: "TOKEN_EXPIRED",
      };
    case "used":
      return {
        ok: false,
        message: "تم استخدام رابط إعادة التعيين مسبقًا — اطلب رابطًا جديدًا",
        code: "TOKEN_USED",
      };
    default:
      return {
        ok: false,
        message: "رابط إعادة التعيين غير صالح",
        code: "TOKEN_INVALID",
      };
  }
}

/* ------------------------------------------------------------------ */
/* Platform account management (SUPER_ADMIN only)                       */
/* ------------------------------------------------------------------ */

/** All accounts with their school — for the platform management area. */
export async function listPlatformAccounts() {
  const users = await db.user.findMany({
    include: { school: { select: { id: true, nameAr: true } } },
    orderBy: { createdAt: "desc" },
  });
  return users.map(toSafeUser);
}

export type CreateOfficeManagerResult = AuthResult<SafeAccount>;

/**
 * Create a DEVELOPMENT_OFFICE_MANAGER account. Hard guarantees:
 *   - actor must be SUPER_ADMIN (checked here, again, on the server);
 *   - the role is forced — no input can create a SUPER_ADMIN;
 *   - provisioned accounts are pre-verified (created by the platform).
 */
export async function createOfficeManager(
  raw: unknown,
  actor: AdminContext
): Promise<CreateOfficeManagerResult> {
  if (actor.role !== "SUPER_ADMIN") {
    return {
      ok: false,
      message: "إنشاء حسابات الإدارة متاح لمدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  const parsed = createOfficeManagerSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      message: "تحقق من الحقول المدخلة ثم أعد المحاولة",
      fieldErrors: zodAuthFieldErrors(parsed.error),
      code: "VALIDATION_ERROR",
    };
  }
  const input = parsed.data;

  const school = await db.school.findUnique({ where: { id: input.schoolId } });
  if (!school) {
    return {
      ok: false,
      message: "المدرسة المحددة غير موجودة",
      fieldErrors: { schoolId: "اختر مدرسة موجودة" },
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const user = await db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role: "DEVELOPMENT_OFFICE_MANAGER", // forced — never from input
        schoolId: school.id,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
      include: { school: { select: { id: true, nameAr: true } } },
    });
    return { ok: true, data: toSafeUser(user) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      return {
        ok: false,
        message: "البريد الإلكتروني مستخدم بالفعل لحساب آخر",
        fieldErrors: { email: "هذا البريد مسجل بالفعل" },
        code: "VALIDATION_ERROR",
      };
    }
    return { ok: false, message: "تعذر إنشاء الحساب — حدث خطأ غير متوقع" };
  }
}

export type SetAccountActiveResult = AuthResult<SafeAccount>;

/**
 * Activate/deactivate an account (Phase 4 scope: BOTH administrative
 * roles, each inside its own boundary):
 *   - SUPER_ADMIN: any account except SUPER_ADMIN rows and themselves;
 *   - DEVELOPMENT_OFFICE_MANAGER: only accounts of their OWN school
 *     (schoolId comes from the DB session, never the client).
 * SUPER_ADMIN rows are protected for everyone. Deactivation revokes
 * live sessions immediately via tokenVersion.
 */
export async function setAccountActive(
  userId: string,
  isActive: boolean,
  actor: AdminContext
): Promise<SetAccountActiveResult> {
  // Defense in depth: only administrative roles may toggle accounts —
  // teachers/supervisors/deputies/IT are rejected here even if a future
  // caller forgets the action-level redirect.
  if (
    actor.role !== "SUPER_ADMIN" &&
    actor.role !== "DEVELOPMENT_OFFICE_MANAGER" &&
    actor.role !== "SCHOOL_MANAGER"
  ) {
    return {
      ok: false,
      message: "غير مصرح لك بإدارة الحسابات — هذه العملية إدارية فقط",
      code: "FORBIDDEN",
    };
  }
  if (userId === actor.id) {
    return {
      ok: false,
      message: "لا يمكنك تغيير حالة حسابك الشخصي",
      code: "FORBIDDEN",
    };
  }

  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target) {
    return { ok: false, message: "المستخدم غير موجود", code: "NOT_FOUND" };
  }
  if (target.role === "SUPER_ADMIN") {
    return {
      ok: false,
      message: "لا يمكن إيقاف حساب مدير المنصة — هذه العملية محمية",
      code: "FORBIDDEN",
    };
  }
  if (
    (actor.role === "DEVELOPMENT_OFFICE_MANAGER" ||
      actor.role === "SCHOOL_MANAGER") &&
    target.schoolId !== actor.schoolId
  ) {
    return {
      ok: false,
      message: "لا يمكنك إدارة حسابات خارج مدرستك — العملية مرفوضة",
      code: "FORBIDDEN",
    };
  }

  // Deactivation revokes live sessions immediately via tokenVersion.
  const updated = await db.user.update({
    where: { id: userId },
    data: {
      isActive,
      tokenVersion: isActive ? undefined : { increment: 1 },
    },
    include: { school: { select: { id: true, nameAr: true } } },
  });
  return { ok: true, data: toSafeUser(updated) };
}

/* ------------------------------------------------------------------ */
/* Secure account deletion (SUPER_ADMIN + SCHOOL_MANAGER only)          */
/* ------------------------------------------------------------------ */

export type DeleteAccountResult = AuthResult<SafeAccount>;

/**
 * Delete ONE user account — the destructive counterpart of
 * setAccountActive, with a deliberately NARROWER actor set.
 *
 * DELETION STRATEGY — PERMANENT PHYSICAL DELETION (explicit product
 * requirement; NOT deactivation/suspension). The account row is removed
 * from `users` inside ONE transaction, so:
 *   1. The login credential ceases to exist — authenticateCredentials
 *      finds no row and fails exactly like an unknown email.
 *   2. The UNIQUE email is RELEASED IMMEDIATELY: registration
 *      validation, duplicate-email checks and invitation flows
 *      (`db.user.findUnique({ where: { email } })`) see a free email
 *      and a new registration creates a completely NEW identity —
 *      the old account is never restored or reused.
 *   3. Every live JWT session dies on the next request (getCurrentUser
 *      re-reads the DB; the missing row logs the session out), and the
 *      one-time tokens (password reset / email verification) cascade-
 *      away with the row via their onDelete: Cascade FKs.
 *
 * HISTORICAL DATA — preserved, never cascade-destroyed. The schema was
 * reshaped for exactly this contract (migration
 * 20251209000000_permanent_user_deletion): every institutional record
 * that must outlive its author/participant now carries a NULLABLE User
 * FK with `onDelete: SetNull` — Certificate.teacher/issuedBy (plus the
 * holderName/issuedByName name snapshots that keep certificates and
 * public verification valid), Course/TrainingProgram/Assessment
 * createdBy, AssessmentAttempt.user, Assignment.createdBy,
 * AssignmentSubmission.teacher, Survey.owner, FollowUp
 * teacher/supervisor/creator and Attachment.uploadedBy. Strictly
 * personal/ephemeral records (enrollments, lesson progress, completions,
 * comments, messages, notifications, growth events, supervision rows,
 * one-time tokens) keep their pre-existing `onDelete: Cascade` and
 * disappear with the account. The FK actions do the work INSIDE the
 * delete transaction — no broken foreign keys, no orphaned rows, and no
 * hidden user record left behind to block email reuse.
 *
 * AUTHORIZATION CONTRACT (single source, server-side, in order):
 *   1. Only SUPER_ADMIN and SCHOOL_MANAGER may delete — deliberately
 *      narrower than the activation toggle: DEVELOPMENT_OFFICE_MANAGER
 *      (and every other role) is rejected even though it can toggle.
 *   2. Self-deletion is impossible — checked HERE, not in the UI, so
 *      direct server-action calls cannot bypass it.
 *   3. The target is loaded from the DATABASE — no client-supplied
 *      role/school/ownership field exists in this signature at all.
 *   4. SUPER_ADMIN rows are protected for everyone (platform-owner
 *      class) — SUPER_ADMIN may delete every OTHER regular account
 *      platform-wide, but never a SUPER_ADMIN row.
 *   5. SCHOOL_MANAGER may delete ONLY accounts whose schoolId equals the
 *      actor's DB-session school — cross-school targets are rejected.
 */
export async function deleteUserAccount(
  userId: string,
  actor: AdminContext
): Promise<DeleteAccountResult> {
  // 1) Deletion is granted to exactly two roles. Defense in depth: this
  //    gate holds even when the action-level redirect is bypassed by a
  //    direct call with a forged context.
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "SCHOOL_MANAGER") {
    return {
      ok: false,
      message: "حذف الحسابات متاح للمدير العام ومدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  // 2) Nobody deletes their own currently authenticated account.
  if (userId === actor.id) {
    return {
      ok: false,
      message: "لا يمكنك حذف حسابك الشخصي",
      code: "FORBIDDEN",
    };
  }

  // 3) Target identity comes from the database — never the client.
  const target = await db.user.findUnique({
    where: { id: userId },
    include: { school: { select: { id: true, nameAr: true } } },
  });
  if (!target) {
    return { ok: false, message: "المستخدم غير موجود", code: "NOT_FOUND" };
  }

  // 4) SUPER_ADMIN rows are protected for everyone.
  if (target.role === "SUPER_ADMIN") {
    return {
      ok: false,
      message: "حسابات مدير المنصة محمية — لا يمكن حذفها",
      code: "FORBIDDEN",
    };
  }

  // 5) School fence — the manager's schoolId comes from the DB session
  //    (AdminContext), the target's from the DB row; nothing client-side
  //    participates in the comparison.
  if (
    actor.role === "SCHOOL_MANAGER" &&
    target.schoolId !== actor.schoolId
  ) {
    return {
      ok: false,
      message: "لا يمكنك حذف حسابات خارج مدرستك — العملية مرفوضة",
      code: "FORBIDDEN",
    };
  }

  // 6) THE DELETION ITSELF — permanent, physical, atomic. One statement
  //    inside one transaction: the DB-level referential actions declared
  //    in the schema do the rest —
  //      · CASCADE removes the strictly personal records (one-time
  //        tokens, enrollments, lesson progress, completions, comments,
  //        messages, notifications, growth events, supervision rows …);
  //      · SET NULL detaches the institutional history (certificates,
  //        courses, programs, assessments, attempts, assignments,
  //        surveys, follow-ups, attachments) so it survives WITHOUT the
  //        account — certificates stay verifiable through their
  //        holderName/issuedByName snapshots.
  //    The unique email dies with the row and is re-registerable
  //    immediately; live sessions fail their next DB re-read.
  await db.$transaction(async (tx) => {
    await tx.user.delete({ where: { id: userId } });
  });

  // 7) Audit trail — the platform's deletion audit is the structured
  //    server-log convention (same as [school-delete]): actor identity +
  //    role, target identity + role + school, timestamp, method. No
  //    secrets, no password material, no tokens — only ids and role keys.
  console.log(
    `[user-delete] actor=${actor.id} actorRole=${actor.role} ` +
      `target=${userId} targetRole=${target.role} ` +
      `targetSchool=${target.schoolId ?? "null"} ` +
      `deletedAt=${new Date().toISOString()} method=permanent-delete`
  );

  // The safe projection is built from the PRE-delete row (the account
  // no longer exists to re-read) — used for the success message only.
  return { ok: true, data: toSafeUser(target) };
}

/* ------------------------------------------------------------------ */
/* Suspended-account restore (SUPER_ADMIN + SCHOOL_MANAGER only)        */
/* ------------------------------------------------------------------ */

export type RestoreSuspendedAccountResult = AuthResult<SafeAccount>;

/**
 * Restore ONE suspended (isActive = false) account back to the normal
 * active state — the «استرجاع الحساب» side of the suspended-accounts
 * management contract in the user directory.
 *
 * REUSE — no new mechanism, no new status value, no identity change:
 * the actual state flip is performed by the EXISTING activation logic
 * (setAccountActive with isActive = true), which keeps the same account
 * row, the same ID, the same profile/history and changes nothing else.
 * A restored account signs in again under the platform's ordinary
 * credential rules — nothing about it is re-issued or recreated.
 *
 * AUTHORIZATION CONTRACT (deliberately aligned with deleteUserAccount,
 * narrower than the generic activation toggle, single source,
 * server-side, in order):
 *   1. Only SUPER_ADMIN and SCHOOL_MANAGER may restore — the office
 *      manager (and every other role) is rejected HERE even though it
 *      can use the details-page toggle; a direct server-action call
 *      cannot widen the feature's actor set.
 *   2. Nobody manages their own currently authenticated account —
 *      unreachable in practice (an actor is always active), checked
 *      anyway as defense in depth.
 *   3. The target is loaded from the DATABASE — no client-supplied
 *      role/school/status field exists in this signature at all.
 *   4. SUPER_ADMIN rows are protected for everyone (platform-owner
 *      class) — same rule as deletion.
 *   5. SCHOOL_MANAGER may restore ONLY accounts whose schoolId equals
 *      the actor's DB-session school — cross-school targets are
 *      rejected (re-checked inside setAccountActive as well).
 *   6. The target must ACTUALLY be suspended — restoring an
 *      already-active account is a contract violation, not a silent
 *      no-op success, so the caller gets an explicit rejection.
 */
export async function restoreSuspendedAccount(
  userId: string,
  actor: AdminContext
): Promise<RestoreSuspendedAccountResult> {
  // 1) Feature actor set — exactly the two administrative roles.
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "SCHOOL_MANAGER") {
    return {
      ok: false,
      message: "استرجاع الحسابات الموقوفة متاح للمدير العام ومدير المنصة فقط",
      code: "FORBIDDEN",
    };
  }

  // 2) Nobody manages their own account through this feature.
  if (userId === actor.id) {
    return {
      ok: false,
      message: "لا يمكنك إدارة حسابك الشخصي من هنا",
      code: "FORBIDDEN",
    };
  }

  // 3) Target identity comes from the database — never the client.
  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, schoolId: true, isActive: true },
  });
  if (!target) {
    return { ok: false, message: "المستخدم غير موجود", code: "NOT_FOUND" };
  }

  // 4) SUPER_ADMIN rows are protected for everyone.
  if (target.role === "SUPER_ADMIN") {
    return {
      ok: false,
      message: "حسابات مدير المنصة محمية — لا يمكن إدارتها من هنا",
      code: "FORBIDDEN",
    };
  }

  // 5) School fence — both sides come from the DB session / DB row.
  if (actor.role === "SCHOOL_MANAGER" && target.schoolId !== actor.schoolId) {
    return {
      ok: false,
      message: "لا يمكنك إدارة حسابات خارج مدرستك — العملية مرفوضة",
      code: "FORBIDDEN",
    };
  }

  // 6) The action is «restore a SUSPENDED account» — an already-active
  //    target is rejected instead of silently re-activating.
  if (target.isActive) {
    return {
      ok: false,
      message: "الحساب نشط بالفعل — لا يحتاج إلى استرجاع",
      code: "VALIDATION_ERROR",
    };
  }

  // 7) THE RESTORE — through the EXISTING activation logic, unchanged:
  //    same row, same ID, isActive flipped to true only.
  //    setAccountActive re-validates its own gates (they pass by
  //    construction here) and performs the update WITHOUT touching
  //    profile, history, role, school, branch, certificates or any
  //    institutional record — and it does NOT create a new account.
  return setAccountActive(userId, true, actor);
}

/* ------------------------------------------------------------------ */
/* Role-scoped read helpers (supervisor / deputy boundaries)            */
/* ------------------------------------------------------------------ */

/**
 * Teachers visible to a supervisor — the single source of the
 * supervisor boundary (Phase 4 semantics):
 *   1. EXPLICIT assignments (TeacherSupervisorAssignment), and
 *   2. branch-derived teachers of the branches assigned to them
 *      (the Phase 3 boundary, preserved),
 * both confined to the supervisor's OWN school and ACTIVE accounts
 * only. When a teacher's explicit assignment moves to another
 * supervisor, the former supervisor keeps visibility ONLY if another
 * valid grant (branch coverage) still applies.
 */
export async function listTeachersForSupervisor(supervisorId: string) {
  const supervisor = await db.user.findUnique({
    where: { id: supervisorId },
    include: { supervisorAssignments: { select: { branchId: true } } },
  });
  if (
    !supervisor ||
    supervisor.role !== "EDUCATIONAL_SUPERVISOR" ||
    !supervisor.schoolId
  ) {
    return [];
  }

  const branchIds = supervisor.supervisorAssignments.map((a) => a.branchId);

  const branchDerived =
    branchIds.length > 0
      ? await db.user.findMany({
          where: {
            role: "TEACHER",
            isActive: true,
            schoolId: supervisor.schoolId, // never outside the supervisor's school
            branchId: { in: branchIds },
          },
          include: { branch: { select: { id: true, nameAr: true } } },
        })
      : [];

  const explicitRows = await db.teacherSupervisorAssignment.findMany({
    where: { supervisorId, schoolId: supervisor.schoolId },
    include: {
      teacher: {
        include: { branch: { select: { id: true, nameAr: true } } },
      },
    },
  });

  // Merge by id — explicit rows win; keep ACTIVE teachers only.
  const byId = new Map<string, (typeof branchDerived)[number]>();
  for (const teacher of branchDerived) byId.set(teacher.id, teacher);
  for (const row of explicitRows) {
    if (
      row.teacher &&
      row.teacher.isActive &&
      row.teacher.schoolId === supervisor.schoolId
    ) {
      byId.set(row.teacher.id, row.teacher);
    }
  }

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** Branches a supervisor is assigned to (their own school only). */
export async function listSupervisorAssignments(supervisorId: string) {
  return db.supervisorAssignment.findMany({
    where: { supervisorId },
    include: { branch: { select: { id: true, nameAr: true, stage: true } } },
    orderBy: { createdAt: "asc" },
  });
}

/** Explicit read-only grants for a deputy (school-wide or per branch). */
export async function listDeputyGrants(deputyId: string) {
  return db.deputyGrant.findMany({
    where: { userId: deputyId },
    include: {
      school: { select: { id: true, nameAr: true } },
      branch: { select: { id: true, nameAr: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/** School identity for registration screens (public-safe fields). */
export async function getRegistrationSchool(slug: string) {
  return db.school.findUnique({
    where: { slug },
    select: {
      id: true,
      nameAr: true,
      nameEn: true,
      slug: true,
      logoUrl: true,
      brandColor: true,
      isActive: true,
      branches: {
        where: { isActive: true },
        select: { id: true, nameAr: true, stage: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}