"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { deleteSchool, type SchoolDeletionSummary } from "@/lib/schools/delete";
import {
  createBranch,
  createSchool,
  setBranchActive,
  setBranchManager,
  setSchoolActive,
  updateBranch,
  updateSchool,
  type SchoolWithBranchCount,
} from "@/lib/schools/service";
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

/** Activate/deactivate a school (non-destructive toggle). */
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

/* ---------------- Permanent deletion (destructive) ---------------- */

/**
 * PERMANENTLY delete ONE school with ALL of its dependent data
 * (accounts, courses, exams, assignments, certificates, surveys,
 * follow-ups, archives, storage files). SUPER_ADMIN-only — the role is
 * re-verified server-side inside the service (requireAdminContext);
 * the dialog's typed-name confirmation is a client-side guard only.
 * Thin wrapper: every rule lives in src/lib/schools/delete.ts.
 */
export async function deleteSchoolAction(
  schoolId: string
): Promise<ServiceResult<SchoolDeletionSummary>> {
  const result = await deleteSchool(schoolId);
  if (result.ok) {
    revalidatePath("/schools");
    revalidatePath("/");
  }
  return result;
}