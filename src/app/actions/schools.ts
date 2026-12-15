"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createBranch,
  createSchool,
  setBranchActive,
  setBranchManager,
  setGeneralManagerCertificateSetting,
  setSchoolActive,
  updateBranch,
  updateSchool,
  type SchoolWithBranchCount,
} from "@/lib/schools/service";
import {
  deleteSchool,
  type SchoolDeletionSummary,
} from "@/lib/schools/delete";
import type { ServiceResult } from "@/lib/validation/schools";

/* ------------------------------------------------------------------ */
/* Server actions for the school management module.                    */
/*                                                                     */
/* Thin, non-testable wrappers around src/lib/schools/service.ts:      */
/* they add cache invalidation only. ALL validation, authorization     */
/* (dev admin today) and tenant-ownership checks live in the service   */
/* layer and run on the server for every call.                         */
/* ------------------------------------------------------------------ */

function revalidateSchoolPaths(schoolId?: string) {
  revalidatePath("/");
  revalidatePath("/schools");
  // The school manager's branches register lives on its own route —
  // every school/branch mutation refreshes it too, so the list and the
  // header statistics (فروع / نشط / معلمون) update immediately.
  revalidatePath("/branches");
  if (schoolId) revalidatePath(`/schools/${schoolId}`);
}

export type SchoolFormState = ServiceResult<SchoolWithBranchCount> | { ok: false } | null;

export async function createSchoolAction(
  _prevState: SchoolFormState,
  formData: FormData
): Promise<SchoolFormState> {
  const payload = {
    nameAr: String(formData.get("nameAr") ?? ""),
    nameEn: String(formData.get("nameEn") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    logoUrl: String(formData.get("logoUrl") ?? ""),
    brandColor: String(formData.get("brandColor") ?? ""),
    isActive: formData.get("isActive") === "on",
  };

  const result = await createSchool(payload);
  if (result.ok) {
    revalidateSchoolPaths(result.data.id);
    redirect(`/schools/${result.data.id}`);
  }
  return result;
}

export async function updateSchoolAction(
  _prevState: SchoolFormState,
  formData: FormData
): Promise<SchoolFormState> {
  const payload = {
    id: String(formData.get("id") ?? ""),
    nameAr: String(formData.get("nameAr") ?? ""),
    nameEn: String(formData.get("nameEn") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    logoUrl: String(formData.get("logoUrl") ?? ""),
    brandColor: String(formData.get("brandColor") ?? ""),
  };

  const result = await updateSchool(payload);
  if (result.ok) revalidateSchoolPaths(result.data.id);
  return result;
}

/** Activate/deactivate a school (deletion is intentionally not offered). */
export async function setSchoolActiveAction(
  schoolId: string,
  isActive: boolean
): Promise<ServiceResult<SchoolWithBranchCount>> {
  const result = await setSchoolActive(schoolId, isActive);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

/* ----------------------------- Branches --------------------------- */

export type BranchMutationState = ServiceResult<unknown> | null;

/**
 * The multi-select classification checklist posts its checked values as
 * repeated `stages` / `genders` fields; getAll collects them in order.
 * The legacy single `stage` field is no longer sent by the UI.
 */
function checklistValues(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .map((value) => String(value))
    .filter((value) => value.length > 0);
}

export async function createBranchAction(
  schoolId: string,
  formData: FormData
): Promise<BranchMutationState> {
  const managerRaw = String(formData.get("branchManagerId") ?? "");
  const payload = {
    schoolId,
    nameAr: String(formData.get("nameAr") ?? ""),
    nameEn: String(formData.get("nameEn") ?? ""),
    stages: checklistValues(formData, "stages"),
    genders: checklistValues(formData, "genders"),
    branchManagerId: managerRaw === "none" ? "" : managerRaw,
    isActive: formData.get("isActive") === "on",
  };

  const result = await createBranch(payload);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

export async function updateBranchAction(
  schoolId: string,
  formData: FormData
): Promise<BranchMutationState> {
  // The dialog's "بدون مدير" option posts the "none" sentinel — map it
  // to the schema's "" (clear). Any real id assigns that manager; the
  // dialog always posts the current manager as the default, so leaving
  // it untouched keeps the existing assignment.
  const managerRaw = String(formData.get("branchManagerId") ?? "");
  const payload = {
    schoolId,
    branchId: String(formData.get("branchId") ?? ""),
    nameAr: String(formData.get("nameAr") ?? ""),
    nameEn: String(formData.get("nameEn") ?? ""),
    stages: checklistValues(formData, "stages"),
    genders: checklistValues(formData, "genders"),
    branchManagerId: managerRaw === "none" ? "" : managerRaw,
  };

  const result = await updateBranch(payload);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

export async function setBranchActiveAction(
  schoolId: string,
  branchId: string,
  isActive: boolean
): Promise<BranchMutationState> {
  const result = await setBranchActive(schoolId, branchId, isActive);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

/** Assign (or clear) a branch's BRANCH_MANAGER — school-manager action. */
export async function setBranchManagerAction(
  schoolId: string,
  branchId: string,
  managerUserId: string | null
): Promise<BranchMutationState> {
  const result = await setBranchManager(schoolId, branchId, managerUserId);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

/**
 * Delete ONE school — platform-owner action. A thin wrapper: all
 * authorization (requireAdminContext + the SUPER_ADMIN-only fence) and
 * the cascade live inside deleteSchool; the actor NEVER comes from the
 * client. The confirmation dialog awaits it with the school id alone.
 */
export async function deleteSchoolAction(
  schoolId: string
): Promise<ServiceResult<SchoolDeletionSummary>> {
  const result = await deleteSchool(schoolId);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}

/**
 * Toggle the school's optional General Manager certificate-signature
 * setting (showGeneralManagerOnCertificates) — a thin wrapper: all
 * authorization (SCHOOL_MANAGER own-school / SUPER_ADMIN, tenant fence)
 * lives inside the service; the actor NEVER comes from the client.
 * Returns the STORED value so the toggle always reflects the truth.
 */
export async function setGeneralManagerCertificateSettingAction(
  schoolId: string,
  enabled: boolean
): Promise<ServiceResult<{ showGeneralManagerOnCertificates: boolean }>> {
  const result = await setGeneralManagerCertificateSetting(schoolId, enabled);
  if (result.ok) revalidateSchoolPaths(schoolId);
  return result;
}