import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { db } from "@/lib/db";
import {
  createSessionToken,
  verifySessionToken,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from "@/lib/auth/token";

/* ------------------------------------------------------------------ */
/* Server-side session handling.                                        */
/*                                                                      */
/* The cookie is httpOnly + SameSite=Lax (+ Secure in production) and   */
/* holds a stateless JWT. Every authorization decision re-reads the     */
/* user from the database — role/activation/verification changes apply  */
/* on the very next request. localStorage is never a security boundary. */
/*                                                                      */
/* PENDING ACTIVATION MODEL (teacher self-registration):                */
/*                                                                      */
/*   getCurrentUser()  -> ACTIVE users only. Inactive rows resolve as   */
/*      null, so EVERY consumer that checks it — all ~30 pages, all     */
/*      server actions and every API route — fails closed for a pending */
/*      account with NO per-file changes. This function stays the       */
/*      single global data-access boundary: a pending session simply    */
/*      does not exist for any data surface.                            */
/*                                                                      */
/*   getPendingTeacherSession() -> resolves ONLY the pending state of   */
/*      a self-registered teacher (role TEACHER + registrationLinkId    */
/*      + inactive). Used exclusively by requireUser() and the          */
/*      /pending-activation page to RENDER the dedicated teacher gate   */
/*      screen — never to hand out data.                                */
/*                                                                      */
/*   requireUser()      -> the central page gate:                       */
/*        active user        -> returned;                               */
/*        pending teacher    -> redirect /pending-activation (the       */
/*                              Teacher-interface screen, teacher       */
/*                              sidebar visible, zero page content);    */
/*        no/anon session    -> redirect /login?next=…                  */
/*      Because every page (teacher pages, manager pages, any other     */
/*      role's pages) resolves its actor through requireUser or the     */
/*      requireXContext() family built on it, a pending teacher is      */
/*      structurally unable to render ANY protected page — including    */
/*      School Manager pages reached by typing the URL manually.        */
/*                                                                      */
/*   Suspended provisioned accounts (role ≠ TEACHER or no               */
/*   registrationLinkId) never qualify for the pending surface — they   */
/*   keep the original lockout (requireUser -> /login; sign-in itself   */
/*   is rejected as INACTIVE by the service).                           */
/* ------------------------------------------------------------------ */

export { SESSION_COOKIE };

/** Session-safe user projection — passwordHash NEVER leaves this module. */
export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: string;
  schoolId: string | null;
  branchId: string | null;
  isActive: boolean;
  emailVerifiedAt: Date | null;
  tokenVersion: number;
}

/** Issue a session token for the user and set the auth cookie. */
export async function createSessionCookie(
  userId: string,
  tokenVersion: number
): Promise<void> {
  const token = await createSessionToken({ sub: userId, tv: tokenVersion });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** Clear the auth cookie (logout). */
export async function destroySessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

/**
 * Resolve the current ACTIVE user from the session cookie, with all
 * security state re-checked against the database. Returns null for any
 * failure: no cookie, invalid/expired token, unknown user, deactivated
 * (pending or suspended) account, or stale tokenVersion.
 *
 * cache() keeps one DB read per request even when several components ask.
 */
export const getCurrentUser = cache(async (): Promise<SafeUser | null> => {
  try {
    const store = await cookies();
    const claims = await verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!claims) return null;

    const user = await db.user.findUnique({ where: { id: claims.sub } });
    if (!user || !user.isActive) return null;
    if (user.tokenVersion !== claims.tv) return null;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
      branchId: user.branchId,
      isActive: user.isActive,
      emailVerifiedAt: user.emailVerifiedAt,
      tokenVersion: user.tokenVersion,
    };
  } catch {
    // A missing AUTH_SECRET or a database hiccup means "not signed in"
    // rather than a crashed page; the provisioning/login flows surface
    // configuration errors explicitly.
    return null;
  }
});

/**
 * Resolve the PENDING self-registered teacher behind a valid session
 * cookie — and ONLY that state. A row qualifies when it is inactive,
 * carries the TEACHER role, and was created through a school
 * registration link (registrationLinkId set). Anything else — active
 * users, suspended staff, deactivated provisioned teachers — resolves
 * as null, exactly like an anonymous request.
 *
 * This is a RENDER-ONLY resolver for the dedicated pending-activation
 * surface. It never satisfies a data query: every page, action and API
 * that resolves data goes through getCurrentUser(), which stays
 * active-only, so a pending teacher can never read or write platform
 * content (courses, lessons, assessments, certificates, statistics,
 * reports, messaging, files …) through any surface.
 */
export const getPendingTeacherSession = cache(
  async (): Promise<SafeUser | null> => {
    try {
      const store = await cookies();
      const claims = await verifySessionToken(store.get(SESSION_COOKIE)?.value);
      if (!claims) return null;

      const user = await db.user.findUnique({ where: { id: claims.sub } });
      if (!user) return null;
      if (user.isActive) return null; // active users use getCurrentUser
      if (user.role !== "TEACHER") return null; // pending state is teacher-only
      if (!user.registrationLinkId) return null; // must be self-registered
      if (user.tokenVersion !== claims.tv) return null; // revoked sessions

      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
        branchId: user.branchId,
        isActive: user.isActive,
        emailVerifiedAt: user.emailVerifiedAt,
        tokenVersion: user.tokenVersion,
      };
    } catch {
      return null;
    }
  }
);

/**
 * Require a signed-in ACTIVE user or redirect:
 *   - unauthenticated                          -> /login?next=…
 *   - pending self-registered teacher          -> /pending-activation
 *     (the dedicated Teacher-interface gate screen — teacher sidebar
 *      visible, no page content; this also covers School Manager URLs
 *      typed manually, because manager pages resolve their actor
 *      through requireUser → requireAdminContext on this same path)
 *   - suspended non-pending account with a stale cookie -> /login
 *     (the service rejects its sign-in; the stale cookie grants nothing)
 */
export async function requireUser(nextPath?: string): Promise<SafeUser> {
  const user = await getCurrentUser();
  if (user) return user;

  const pending = await getPendingTeacherSession();
  if (pending) redirect("/pending-activation");

  const query = nextPath
    ? `?next=${encodeURIComponent(sanitizeNextPath(nextPath))}`
    : "";
  redirect(`/login${query}`);
}

/** Whitelist internal redirects coming from the ?next= parameter. */
export function sanitizeNextPath(value: string | undefined | null): string {
  if (value && value.startsWith("/") && !value.startsWith("//")) return value;
  return "/";
}