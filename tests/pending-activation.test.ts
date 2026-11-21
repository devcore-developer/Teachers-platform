/**
 * Pending-activation authorization tests — teacher self-registration.
 *
 * Runs against the shared dedicated SQLite database (prisma/
 * test-platform.db) with the real Prisma client — no mocks for the
 * data layer. Covers the security-critical contract of the pending
 * activation workflow:
 *
 *   1. the role is FORCED to TEACHER (role injection is impossible);
 *   2. the account is created inactive + pre-verified + link-anchored;
 *   3. the creation result carries the sign-in identity ONLY for the
 *      account this form created (never for duplicate suppression);
 *   4. pending credentials sign in with pendingActivation=true (the
 *      pending session grants zero data access by construction —
 *      getCurrentUser() stays active-only);
 *   5. a suspended provisioned teacher is NOT a pending session
 *      (INACTIVE lockout semantics preserved);
 *   6. after activation (IT coordinator assigns a supervisor) the SAME
 *      credentials sign in fully, the role stays TEACHER and the
 *      tokenVersion is unchanged — the pending session keeps working:
 *      no re-registration, no new account.
 *
 * Run: bun test tests/pending-activation.test.ts
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import path from "node:path";

const PROJECT_ROOT = path.join(import.meta.dir, "..");
// Shared dedicated test database — identical to the other suites so the
// Prisma client singleton is created once per process (bun runs every
// test file in one process). Suites run sequentially; each cleans up.
const TEST_DB_URL = `file:${path.join(PROJECT_ROOT, "prisma", "test-platform.db")}`;

// MUST be assigned before the dynamic imports below.
process.env.DATABASE_URL = TEST_DB_URL;
process.env.AUTH_SECRET =
  "test-secret-for-pending-suite-0123456789abcdef0123456789";

beforeAll(() => {
  execSync("bunx prisma db push --skip-generate --accept-data-loss", {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: "pipe",
  });
});

afterAll(async () => {
  await db.emailVerificationToken.deleteMany({});
  await db.passwordResetToken.deleteMany({});
  await db.supervisorAssignment.deleteMany({});
  await db.registrationLink.deleteMany({});
  await db.user.deleteMany({});
  await db.branch.deleteMany({});
  await db.school.deleteMany({});
});

// Dynamic imports AFTER the env override.
const { db } = await import("@/lib/db");
const { registerTeacher, authenticateCredentials } = await import(
  "@/lib/users/service"
);
const { createRegistrationLink } = await import(
  "@/lib/registration-links/service"
);
const { createSchool, createBranch } = await import("@/lib/schools/service");

const SUPER_ADMIN_CTX = {
  id: "ctx-super-pending",
  name: "مدير المنصة",
  role: "SUPER_ADMIN" as const,
  schoolId: null,
};

const TEACHER_EMAIL = "pending.teacher@test.local";
const TEACHER_PASSWORD = "Teacher123";

let schoolId = "";
let rawToken = "";

describe("Pending activation — registration & access control", () => {
  /* Fixtures: school + branch + one ACTIVE registration link. */
  test("fixtures: school, branch and a registration link are provisioned", async () => {
    const school = await createSchool(
      { nameAr: "مدرسة التفعيل المعلق", slug: "pending-school-a", isActive: true },
      SUPER_ADMIN_CTX
    );
    expect(school.ok).toBeTrue();
    if (!school.ok) return;
    schoolId = school.data.id;

    const branch = await createBranch(
      { schoolId, nameAr: "فرع التفعيل", stage: "primary", isActive: true },
      SUPER_ADMIN_CTX
    );
    expect(branch.ok).toBeTrue();

    const link = await createRegistrationLink(SUPER_ADMIN_CTX, { schoolId });
    expect(link.ok).toBeTrue();
    if (!link.ok) return;
    expect(link.data.rawToken.length).toBeGreaterThan(0);
    rawToken = link.data.rawToken;
  });

  /* 1. Forced role + pending creation state ------------------------ */
  test("self-registration forces TEACHER, inactive, pre-verified — role injection is ignored", async () => {
    const result = await registerTeacher(
      {
        token: rawToken,
        name: "معلم الحساب المعلق",
        email: TEACHER_EMAIL, // mixed-case normalization is the schema's job
        password: TEACHER_PASSWORD,
        confirmPassword: TEACHER_PASSWORD,
        branchId: "",
        // Malicious extras — the schema strips them and the service
        // forces the role and the school from the token resolution.
        role: "SUPER_ADMIN",
        schoolId: "school-forged-id",
        isActive: true,
      } as never,
      { appBaseUrl: "http://localhost:3000" }
    );

    expect(result.ok).toBeTrue();
    if (!result.ok) return;
    expect(result.status).toBe("created");
    // Identity returned ONLY for the created account — powers the
    // pending session established by registerAction.
    expect(typeof result.userId).toBe("string");
    expect(typeof result.tokenVersion).toBe("number");

    const created = await db.user.findUnique({
      where: { email: TEACHER_EMAIL },
    });
    expect(created?.role).toBe("TEACHER"); // forced — never chosen
    expect(created?.schoolId).toBe(schoolId); // from the token, never the input
    expect(created?.isActive).toBeFalse(); // PENDING — the activation gate
    expect(created?.emailVerifiedAt).not.toBeNull(); // pre-verified by policy
    expect(created?.registrationLinkId).not.toBeNull(); // durable source anchor
    expect(created?.passwordHash.startsWith("$2")).toBeTrue();
  });

  /* 2. Duplicate suppression carries NO identity ------------------- */
  test("duplicate suppression returns ok but never sign-in identity", async () => {
    const result = await registerTeacher(
      {
        token: rawToken,
        name: "محاولة مكررة",
        email: TEACHER_EMAIL,
        password: TEACHER_PASSWORD,
        confirmPassword: TEACHER_PASSWORD,
        branchId: "",
      },
      { appBaseUrl: "http://localhost:3000" }
    );

    expect(result.ok).toBeTrue();
    if (!result.ok) return;
    expect(result.status).toBe("duplicate_suppressed");
    // An existing account is NEVER signed into from the public
    // registration form (that would be an account takeover).
    expect(result.userId).toBeUndefined();
    expect(result.tokenVersion).toBeUndefined();
  });

  /* 3. Pending credentials sign in as PENDING ---------------------- */
  test("pending teacher signs in with pendingActivation=true", async () => {
    const row = await db.user.findUnique({ where: { email: TEACHER_EMAIL } });
    if (!row) throw new Error("pending teacher row missing");

    const auth = await authenticateCredentials(TEACHER_EMAIL, TEACHER_PASSWORD);
    expect(auth.ok).toBeTrue();
    if (!auth.ok) return;
    expect(auth.pendingActivation).toBeTrue();
    expect(auth.tokenVersion).toBe(row.tokenVersion);
  });

  test("wrong password on a pending account still rejects as INVALID_CREDENTIALS", async () => {
    const auth = await authenticateCredentials(TEACHER_EMAIL, "wrong-pass");
    expect(auth.ok).toBeFalse();
    if (auth.ok) return;
    expect(auth.code).toBe("INVALID_CREDENTIALS");
  });

  /* 4. Suspended provisioned teacher ≠ pending session ------------- */
  test("a suspended provisioned teacher is locked out, not routed to pending", async () => {
    const provisioned = await db.user.create({
      data: {
        name: "معلم مُنشأ إداريًا",
        email: "provisioned.teacher@test.local",
        passwordHash: "$2a$10$C6UzMDM.H6dfI/f/IKcEe.O6kMk0GUxJxcJ8BWqMEFmVQOUcHm0F2", // bcrypt of any string
        role: "TEACHER",
        schoolId,
        isActive: false, // suspended — NOT self-registered
        emailVerifiedAt: new Date(),
        registrationLinkId: null,
      },
    });

    const auth = await authenticateCredentials(
      "provisioned.teacher@test.local",
      "whatever"
    );
    expect(auth.ok).toBeFalse();
    if (auth.ok) return;
    expect(auth.code).toBe("INACTIVE"); // suspension semantics preserved

    await db.user.delete({ where: { id: provisioned.id } });
  });

  /* 5. Activation preserves role + tokenVersion -------------------- */
  test("after activation the same credentials sign in fully — no re-registration", async () => {
    const before = await db.user.findUnique({ where: { email: TEACHER_EMAIL } });
    if (!before) throw new Error("teacher row missing before activation");
    expect(before.role).toBe("TEACHER");
    const versionBefore = before.tokenVersion;

    // Simulate the ACT of activation exactly as assignItTeacher performs
    // it (src/lib/it/service.ts): isActive -> true, tokenVersion and
    // role untouched.
    await db.user.update({
      where: { email: TEACHER_EMAIL },
      data: { isActive: true },
    });

    const auth = await authenticateCredentials(TEACHER_EMAIL, TEACHER_PASSWORD);
    expect(auth.ok).toBeTrue();
    if (!auth.ok) return;
    expect(auth.pendingActivation).toBeFalse();

    const after = await db.user.findUnique({ where: { email: TEACHER_EMAIL } });
    if (!after) throw new Error("teacher row missing after activation");
    expect(after.role).toBe("TEACHER"); // never escalated
    expect(after.isActive).toBeTrue();
    expect(after.tokenVersion).toBe(versionBefore); // pending session survives
  });
});