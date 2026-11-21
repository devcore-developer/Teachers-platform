import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/token";

/* ------------------------------------------------------------------ */
/* Perimeter route fence (Next.js 16 proxy — the renamed middleware).   */
/*                                                                      */
/* WHY THIS FILE EXISTS: the project previously had NO middleware at    */
/* all (token.ts even documents that it was designed edge-safe "so the  */
/* middleware can verify tokens" — the fence simply was never written). */
/* Gate screens and app pages were separated only by per-page checks,   */
/* so an unauthenticated visitor could reach internal URLs and get a    */
/* client-side bounce at best, and gate screens could render inside the */
/* authenticated application shell.                                     */
/*                                                                      */
/* WHAT IT ENFORCES (edge-safe — jose only, NO database in the edge     */
/* runtime):                                                            */
/*   1. A visitor with a VALID signed session cookie never lingers on   */
/*      the auth gates (/login, password recovery, email verification)  */
/*      — they are bounced to "/" where the server-side role/activation */
/*      gates take over. (/register is intentionally open to signed-in  */
/*      visitors — see GATE_PREFIXES below.)                            */
/*   2. A visitor WITHOUT a valid session cookie reaches ONLY the       */
/*      public gate surfaces; every other path is redirected to         */
/*      /login?next=<original path> before any page code runs.          */
/*                                                                      */
/* WHAT IT DELIBERATELY DOES NOT DO: role and activation decisions.     */
/* The JWT carries only { sub, tv } — role, isActive and tenant scope   */
/* are ALWAYS re-read from the database in server components/services   */
/* (requireUser → pending → /pending-activation; requireAdminContext →  */
/* non-admin roles → /forbidden; every API/action re-checks its actor). */
/* The proxy is the perimeter; the RSC layer is the authorization       */
/* boundary. A pending teacher holding a valid cookie therefore passes  */
/* this fence and still renders nothing but the pending screen.         */
/*                                                                      */
/* COMPATIBILITY: Next.js 16 loads the file convention proxy.ts with    */
/* the default export below. If this codebase is run on a Next.js      */
/* version that still resolves middleware.ts, rename this file to       */
/* src/middleware.ts — the body works unchanged (the named `middleware` */
/* alias export below covers the older named-export loader).            */
/* AUTH_SECRET is read through process.env — Next.js inlines it into    */
/* the edge bundle from .env at build time (same mechanism token.ts     */
/* relies on everywhere else).                                          */
/* ------------------------------------------------------------------ */

/**
 * Auth gates: signed-in users are bounced to "/" (state 1).
 *
 * /register is deliberately NOT a gate: the registration link is a
 * public surface a signed-in visitor must be able to open — the school
 * manager testing their own link, or a staff member creating their
 * teacher account. Bouncing them to "/" here was the reported incident
 * ("the registration link opened the manager account"): it dropped the
 * signed-in manager straight into their dashboard before the form ever
 * rendered. Session hygiene is enforced at submit time instead —
 * registerAction destroys any inherited cookie before issuing the
 * pending session (or leaving the visitor anonymous), and the register
 * page shows an explicit "your current session will end" notice.
 */
const GATE_PREFIXES = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/account/verify-email",
];

/**
 * Surfaces reachable WITHOUT a session: the gates themselves, the
 * pending-activation screen (a pending teacher's cookie passes the
 * fence and the page resolves its three states server-side), the
 * verify result screens, forbidden and the public certificate verify
 * page.
 */
const PUBLIC_PREFIXES = [
  ...GATE_PREFIXES,
  "/pending-activation",
  "/verify",
  "/forbidden",
];

function matches(pathname: string, prefixes: string[]): boolean {
  return prefixes.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const claims = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value
  );

  // 1. Signed-in visitors never linger on the auth gates.
  if (claims && matches(pathname, GATE_PREFIXES)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // 2. Anonymous requests reach ONLY the public gate surfaces.
  if (!claims && !matches(pathname, PUBLIC_PREFIXES)) {
    const login = new URL("/login", request.url);
    const next = `${pathname}${search}`;
    if (next && next !== "/") {
      login.searchParams.set("next", next);
    }
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

/** Older Next.js loader: middleware.ts with a named `middleware` export. */
export const middleware = proxy;

export const config = {
  matcher: [
    // Everything except the API surface (it authorizes itself with
    // getCurrentUser → 401), Next internals and static assets.
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)",
  ],
};