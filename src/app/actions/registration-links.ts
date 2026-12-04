"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { requireAdminContext, type AdminContext } from "@/lib/auth/dev-admin";
import { resolveAppBaseUrl } from "@/lib/registration-links/url";
import {
  createRegistrationLink,
  registrationLinkUrl,
  revokeRegistrationLink,
} from "@/lib/registration-links/service";

/* ------------------------------------------------------------------ */
/* Registration-link management actions (Development Office Manager).   */
/* Thin wrappers: context comes from the session, tenant scope and all  */
/* rules live in the service layer. The raw token appears ONLY in the   */
/* creation response — it is never logged and never stored in clear.    */
/* ------------------------------------------------------------------ */

export interface RegistrationLinkActionState {
  ok: boolean;
  message?: string;
  /** Creation only — the copyable URL, shown exactly once. */
  linkUrl?: string;
  expiresAt?: string | null;
  code?: string;
}

/**
 * Absolute app base URL for minted registration links. Delegates to the
 * hardened resolver (env override → forwarded headers → safe protocol
 * fallback) instead of trusting the raw Host header — a proxy that
 * omits x-forwarded-host/proto used to mint http://<wrong-host> links,
 * which behaved differently per device/network.
 */
async function appBaseUrl(): Promise<string> {
  return resolveAppBaseUrl(await headers());
}

async function actor(): Promise<AdminContext> {
  return requireAdminContext();
}

export async function createRegistrationLinkAction(
  _prevState: RegistrationLinkActionState | null,
  formData: FormData
): Promise<RegistrationLinkActionState> {
  const ctx = await actor();

  const result = await createRegistrationLink(ctx, {
    schoolId: String(formData.get("schoolId") ?? ""),
    expiresInDays: String(formData.get("expiresInDays") ?? ""),
  });

  if (!result.ok) {
    return { ok: false, message: result.message, code: result.code };
  }

  revalidatePath("/registration-links");

  return {
    ok: true,
    message: "تم توليد رابط التسجيل — انسخه الآن، فلن يُعرض مرة أخرى",
    linkUrl: registrationLinkUrl(await appBaseUrl(), result.data.rawToken),
    expiresAt: result.data.expiresAt?.toISOString() ?? null,
  };
}

export async function revokeRegistrationLinkAction(
  _prevState: RegistrationLinkActionState | null,
  formData: FormData
): Promise<RegistrationLinkActionState> {
  const ctx = await actor();

  const result = await revokeRegistrationLink(ctx, {
    linkId: String(formData.get("linkId") ?? ""),
  });

  if (!result.ok) {
    return { ok: false, message: result.message, code: result.code };
  }

  revalidatePath("/registration-links");

  return {
    ok: true,
    message:
      "تم إلغاء الرابط — لن يُقبل أي تسجيل جديد عبره، وحسابات المعلمين المسجلة سابقًا لم تتأثر",
  };
}