/**
 * Shared session mock for the LEGACY integration suites.
 *
 * The service layer hardened over time: every school-module mutation now
 * resolves its actor from the session (requireAdminContext → requireUser
 * → cookies), which does not exist inside a bare `bun test` process. The
 * older suites were written before that hardening and call the services
 * directly, so they install this mock — a platform-level SUPER_ADMIN —
 * BEFORE their dynamic service imports. Scope/isolation behavior is NOT
 * weakened: rejection paths are covered explicitly by
 * tests/zz-security-isolation.test.ts and the multi-branch suites, which
 * pass REAL (unmocked) contexts or their own narrower session mocks.
 *
 * Must be called before the suite's `await import("@/lib/db")` block.
 */
import { mock } from "bun:test";

const PLATFORM_ADMIN = {
  id: "test-platform-admin",
  name: "مدير المنصة (اختبار)",
  email: "platform-admin@test.local",
  role: "SUPER_ADMIN",
  schoolId: null,
  branchId: null,
  isActive: true,
  emailVerifiedAt: new Date(),
  tokenVersion: 0,
};

export function mockPlatformAdminSession(): void {
  mock.module("@/lib/auth/session", () => ({
    SESSION_COOKIE: "mock-session",
    createSessionCookie: async () => undefined,
    destroySessionCookie: async () => undefined,
    getCurrentUser: async () => PLATFORM_ADMIN,
    requireUser: async () => PLATFORM_ADMIN,
    sanitizeNextPath: (value?: string | null) =>
      value && value.startsWith("/") && !value.startsWith("//") ? value : "/",
  }));
}