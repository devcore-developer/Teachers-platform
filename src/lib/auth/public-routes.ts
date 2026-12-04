/* ------------------------------------------------------------------ */
/* Public-route classification — the SINGLE source of truth for which   */
/* paths render WITHOUT an authenticated session (gate screens).        */
/*                                                                      */
/* WHY THIS MODULE EXISTS: the platform enforces access with per-page   */
/* guards (requireUser / requireAdminContext / ...), and the AppShell   */
/* decides between bare vs full chrome from the same notion of          */
/* "public". Historically every consumer kept its own copy of the       */
/* public list, and the teacher-registration route had NO structural    */
/* statement of its publicness at all — the reported bug class          */
/* (a registration link behaving like a protected route on some         */
/* devices) is exactly the gap this module closes.                      */
/*                                                                      */
/* CONSTRAINTS:                                                         */
/*   • ZERO imports — safe for the edge/proxy runtime AND for unit      */
/*     tests (no db, no jose, no next/headers here).                    */
/*   • Classification is PURE and derives from the pathname ONLY —      */
/*     never from cookies, headers or session state, so the outcome     */
/*     for a given URL cannot vary between devices or sessions.         */
/*   • It NEVER produces a redirect. Enforcement of protected routes    */
/*     stays with the per-page server guards; this module only makes    */
/*     the public surface explicit and testable.                        */
/* ------------------------------------------------------------------ */

/**
 * Public (gate-screen) route prefixes. /register intentionally covers
 * the DYNAMIC token route (`/register/{token}`) through the
 * startsWith(prefix + "/") rule, so the nested registration path can
 * never be mistaken for a protected dashboard route.
 */
export const PUBLIC_ROUTE_PREFIXES = [
  "/login",
  "/register",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/forbidden",
] as const;

/**
 * True when the pathname is a public gate screen. Both the exact
 * prefix (`/register`) and any nested path (`/register/<token>`,
 * `/reset-password/<token>`) count as public; trailing-slash variants
 * normalize to the same result. Query strings are the caller's
 * responsibility — pass pathname only.
 */
export function isPublicRoute(pathname: string): boolean {
  const path = (pathname ?? "").split("?")[0];
  // Normalize ONE trailing slash so /register/ behaves like /register.
  const normalized = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return PUBLIC_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

/** The /register entry kinds the proxy can see from the URL alone. */
export type RegisterPathKind =
  | { kind: "bare"; token: null }
  | { kind: "token"; token: string };

/**
 * Classify a /register request path: bare (no token segment — the
 * friendly "open the full link" screen) or carrying a token segment.
 *
 * Decoding is defensive (try/catch): a malformed percent-escape in a
 * mangled shared link degrades to the RAW segment instead of throwing,
 * so the request still reaches the register page and resolves through
 * the normal token service (which trims and length-checks).
 */
export function classifyRegisterPath(pathname: string): RegisterPathKind {
  const normalized = (pathname ?? "").split("?")[0];
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  // segments[0] === "register" for anything this classifier accepts.
  if (segments[0] !== "register") return { kind: "bare", token: null };
  const rawSegment = segments.slice(1).join("/");
  if (!rawSegment) return { kind: "bare", token: null };
  let decoded = rawSegment;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    // Malformed escape — keep the raw segment; the token service will
    // reject it as invalid (fail-closed) rather than crashing.
  }
  const token = decoded.trim();
  if (!token) return { kind: "bare", token: null };
  return { kind: "token", token };
}

/**
 * Coarse client class from the User-Agent — DIAGNOSTIC ONLY, never a
 * security or rendering decision. Emits a coarse class (not the raw
 * UA string) so logs stay fingerprint-free: "in-app" (WhatsApp /
 * Facebook / Instagram / Line webviews), "mobile", "desktop",
 * "unknown" (missing header).
 */
export function clientClassFromUserAgent(
  userAgent: string | null | undefined
): "in-app" | "mobile" | "desktop" | "unknown" {
  if (!userAgent) return "unknown";
  const ua = userAgent.toLowerCase();
  if (
    ua.includes("whatsapp") ||
    ua.includes("fbav") ||
    ua.includes("fban") ||
    ua.includes("instagram") ||
    ua.includes("line/") ||
    ua.includes("telegrambot") ||
    ua.includes("twitterbot")
  ) {
    return "in-app";
  }
  if (
    ua.includes("mobile") ||
    ua.includes("android") ||
    ua.includes("iphone") ||
    ua.includes("ipad")
  ) {
    return "mobile";
  }
  return "desktop";
}

/** Headers the proxy stamps on every /register response (belt-and-braces). */
export const REGISTER_RESPONSE_HEADERS: Record<string, string> = {
  // Token-specific page — no cache layer (browser, proxy or CDN) may
  // ever reuse a response for a different visitor or token.
  "Cache-Control": "no-store, max-age=0, must-revalidate",
  // Registration links are personal one-time-shared URLs — never index.
  "X-Robots-Tag": "noindex, nofollow",
};