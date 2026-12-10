"use server";

import { revalidatePath } from "next/cache";

import { requireAdminContext } from "@/lib/auth/dev-admin";
import { requireUser } from "@/lib/auth/session";
import {
  assignTeacherSupervisor,
  createStaffAccount,
  removeTeacherSupervisor,
  setDeputyScope,
  setSupervisorBranches,
  updateUserProfileByAdmin,
  updateOwnProfile,
  verifyUserEmailByAdmin,
} from "@/lib/users/directory";
import {
  deleteUserAccount,
  restoreSuspendedAccount,
  setAccountActive,
} from "@/lib/users/service";

/* ------------------------------------------------------------------ */
/* Phase 4 server actions — thin wrappers. Every authorization rule     */
/* lives in the service layer (src/lib/users/directory.ts + service.ts);*/
/* these functions only extract input, call the service and refresh the */
/* affected pages. Nothing security-relevant happens on the client.     */
/* ------------------------------------------------------------------ */

export interface UserFormState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

function refreshUserPaths(userId?: string) {
  revalidatePath("/users");
  revalidatePath("/");
  if (userId) revalidatePath(`/users/${userId}`);
}

/**
 * Select placeholders submit the sentinel "none" — map it to empty so
 * the optional-field validation treats it as "not chosen".
 */
function formValue(formData: FormData, key: string): string {
  const raw = String(formData.get(key) ?? "");
  return raw === "none" ? "" : raw;
}

/* ------------------------ Staff account creation ------------------- */

export async function createStaffAccountAction(
  _prevState: UserFormState | null,
  formData: FormData
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await createStaffAccount(
    {
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
      role: String(formData.get("role") ?? ""),
      branchId: formValue(formData, "branchId"),
      schoolId: formValue(formData, "schoolId"),
    },
    ctx
  );

  if (result.ok) {
    refreshUserPaths(result.data.id);
    return {
      ok: true,
      message: `تم إنشاء حساب ${result.data.name} — موثّق وجاهز للدخول فورًا بالبريد ${result.data.email} وكلمة المرور`,
    };
  }

  return {
    ok: false,
    message: result.message,
    fieldErrors: result.fieldErrors,
  };
}

/* ------------------------ Email confirmation ----------------------- */

/**
 * Confirm an existing account's email (rows created before the
 * immediate-activation policy that stayed "بانتظار التأكيد"). The
 * service re-checks role, school scope and SUPER_ADMIN protection.
 */
export async function verifyUserEmailAction(
  userId: string
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await verifyUserEmailByAdmin(userId, ctx);
  if (result.ok) refreshUserPaths(userId);
  return {
    ok: result.ok,
    message: result.ok
      ? "تم توثيق بريد الحساب — الحساب جاهز للدخول"
      : result.message,
  };
}

/* --------------------------- Status toggle ------------------------- */

export async function setUserActiveAction(
  userId: string,
  isActive: boolean
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await setAccountActive(userId, isActive, ctx);
  if (result.ok) refreshUserPaths(userId);

  return {
    ok: result.ok,
    message: result.ok
      ? isActive
        ? "تم تفعيل الحساب"
        : "تم إيقاف الحساب وإنهاء جلساته النشطة"
      : result.message,
  };
}

/* ------------------------ Account deletion ------------------------- */

/**
 * Delete one user account PERMANENTLY (المدير العام within their school
 * / مدير المنصة platform-wide). Thin wrapper ONLY — the entire
 * authorization contract (actor set, self-deletion ban, SUPER_ADMIN-row
 * protection, school fence) and the physical-deletion transaction live
 * in the service layer, so a direct call with tampered parameters cannot
 * bypass them.
 */
export async function deleteUserAccountAction(
  userId: string
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await deleteUserAccount(userId, ctx);
  if (result.ok) {
    refreshUserPaths(userId);
  }

  return {
    ok: result.ok,
    message: result.ok
      ? `تم حذف حساب ${result.data.name} نهائيًا من قاعدة البيانات وإنهاء جميع جلساته — بريده الإلكتروني متاح الآن للتسجيل من جديد بحساب جديد تمامًا`
      : result.message,
  };
}

/* --------------------- Suspended-account restore ------------------- */

/**
 * Restore ONE suspended account (استرجاع الحساب) from the user
 * directory's suspended-accounts management. Thin wrapper ONLY — the
 * entire authorization contract (SUPER_ADMIN + SCHOOL_MANAGER actor
 * set, self-ban, SUPER_ADMIN-row protection, school fence,
 * suspended-only precondition) and the re-activation through the
 * EXISTING setAccountActive logic live in the service layer, so a
 * direct call with tampered parameters cannot bypass them.
 */
export async function restoreSuspendedUserAction(
  userId: string
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await restoreSuspendedAccount(userId, ctx);
  if (result.ok) refreshUserPaths(userId);

  return {
    ok: result.ok,
    message: result.ok
      ? `تم استرجاع حساب ${result.data.name} — الحساب نشط الآن ويمكن الدخول بنفس البيانات الحالية`
      : result.message,
  };
}

/* --------------------------- Profile edits ------------------------- */

export async function updateUserProfileByAdminAction(
  _prevState: UserFormState | null,
  formData: FormData
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await updateUserProfileByAdmin(
    {
      userId: String(formData.get("userId") ?? ""),
      name: String(formData.get("name") ?? ""),
      branchId: formValue(formData, "branchId"),
    },
    ctx
  );

  if (result.ok) refreshUserPaths(result.data.id);
  return {
    ok: result.ok,
    message: result.ok ? "تم حفظ بيانات الحساب" : result.message,
    fieldErrors: result.ok ? undefined : result.fieldErrors,
  };
}

export async function updateOwnProfileAction(
  _prevState: UserFormState | null,
  formData: FormData
): Promise<UserFormState> {
  const user = await requireUser();

  const result = await updateOwnProfile(
    { name: String(formData.get("name") ?? "") },
    user.id
  );

  if (result.ok) {
    revalidatePath("/my-profile");
    revalidatePath("/");
  }
  return {
    ok: result.ok,
    message: result.ok ? "تم تحديث الاسم" : result.message,
    fieldErrors: result.ok ? undefined : result.fieldErrors,
  };
}

/* --------------------- Supervisor scope + teachers ----------------- */

export async function setSupervisorBranchesAction(
  supervisorId: string,
  branchIds: string[]
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await setSupervisorBranches({ supervisorId, branchIds }, ctx);
  if (result.ok) refreshUserPaths(supervisorId);
  return {
    ok: result.ok,
    message: result.ok ? "تم تحديث نطاق فروع المشرف" : result.message,
  };
}

export async function assignTeacherSupervisorAction(
  _prevState: UserFormState | null,
  formData: FormData
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await assignTeacherSupervisor(
    {
      teacherId: String(formData.get("teacherId") ?? ""),
      supervisorId: String(formData.get("supervisorId") ?? ""),
    },
    ctx
  );

  if (result.ok) refreshUserPaths(result.data.teacherId);
  return {
    ok: result.ok,
    message: result.ok ? "تم إسناد المعلم إلى المشرف" : result.message,
    fieldErrors: result.ok ? undefined : result.fieldErrors,
  };
}

export async function removeTeacherSupervisorAction(
  teacherId: string
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await removeTeacherSupervisor({ teacherId }, ctx);
  if (result.ok) refreshUserPaths(teacherId);
  return {
    ok: result.ok,
    message: result.ok ? "تم إلغاء إسناد المشرف" : result.message,
  };
}

/* ------------------------------ Deputy ----------------------------- */

export async function setDeputyScopeAction(
  deputyId: string,
  mode: "school" | "branches",
  branchIds: string[]
): Promise<UserFormState> {
  const ctx = await requireAdminContext();

  const result = await setDeputyScope({ deputyId, mode, branchIds }, ctx);
  if (result.ok) refreshUserPaths(deputyId);
  return {
    ok: result.ok,
    message: result.ok ? "تم تحديث نطاق اطلاع الوكيل" : result.message,
  };
}