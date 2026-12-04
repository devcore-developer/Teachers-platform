/* ------------------------------------------------------------------ */
/* Registration-link base-URL resolution — PURE and dependency-free so  */
/* it is unit-testable without the Next runtime (headers() is adapted   */
/* by the caller; see the server action).                               */
/*                                                                      */
/* WHY: the registration URL shown once to the school manager was       */
/* previously built from the raw request Host header with an HTTP       */
/* protocol fallback:                                                   */
/*   host  = x-forwarded-host ?? host ?? "localhost:3000"               */
/*   proto = x-forwarded-proto ?? "http"                                */
/* Behind a TLS-terminating reverse proxy that does not forward both    */
/* headers (a very common deployment gap), EVERY generated link was     */
/* minted as http://<internal-or-wrong-host>/register/<token> — a link  */
/* that behaves differently per device/network: some clients repair or */
/* follow it, others land on the wrong host (whose root bounces         */
/* anonymous visitors to /login) or never resolve at all. Canonical     */
/* production links must come from explicit configuration first, with   */
/* a SAFE header derivation second — https by default in production.   */
/* ------------------------------------------------------------------ */

/** Minimal header surface — compatible with Next's ReadonlyHeaders. */
export interface HeaderBag {
  get(name: string): string | null | undefined;
}

/** First comma-separated segment, trimmed — x-forwarded-* lists. */
function firstForwardedValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first ? first : null;
}

/** True when the env value is a usable absolute http(s) base URL. */
function usableEnvBaseUrl(value: string | undefined | null): value is string {
  if (!value) return false;
  const trimmed = value.trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(trimmed);
}

/**
 * Resolve the absolute base URL used to mint shareable registration
 * links, in priority order:
 *
 *   1. APP_BASE_URL / NEXT_PUBLIC_APP_URL env override — the canonical
 *      production domain, immune to proxy header gaps. RECOMMENDED to
 *      set in production.
 *   2. x-forwarded-host + x-forwarded-proto (first list segment each).
 *   3. Host header + protocol fallback: https in production (behind a
 *      TLS proxy that omits x-forwarded-proto, http links are broken
 *      links), http in development.
 *
 * Returns the base WITHOUT a trailing slash, ready for
 * registrationLinkUrl(). Never throws — worst case it degrades to the
 * development default.
 */
export function resolveAppBaseUrl(
  headersLike: HeaderBag,
  env: Record<string, string | undefined> = process.env
): string {
  // 1) Explicit canonical override.
  const override = usableEnvBaseUrl(env.APP_BASE_URL)
    ? env.APP_BASE_URL
    : usableEnvBaseUrl(env.NEXT_PUBLIC_APP_URL)
      ? env.NEXT_PUBLIC_APP_URL
      : null;
  if (override) return override.trim().replace(/\/+$/, "");

  // 2) Forwarded headers — first segment wins.
  const host =
    firstForwardedValue(headersLike.get("x-forwarded-host")) ??
    firstForwardedValue(headersLike.get("host"));

  if (!host) return "http://localhost:3000";

  const forwardedProto = firstForwardedValue(headersLike.get("x-forwarded-proto"));
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : env.NODE_ENV === "production"
        ? "https"
        : "http";

  return `${proto}://${host}`;
}