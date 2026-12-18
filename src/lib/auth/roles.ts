/* ------------------------------------------------------------------ */
/* Canonical role keys — stored in the DB `User.role` column and        */
/* validated with Zod on every write. Arabic labels are UI-only and     */
/* never persisted.                                                     */
/*                                                                      */
/* Eight canonical roles. SCHOOL_MANAGER and IT_COORDINATOR have been   */
/* part of the runtime authorization model since Batch 2 (dev-admin.ts  */
/* contexts, IT service, account creation) — they are now declared      */
/* HERE too so labels, navigation and capability checks stop falling    */
/* back to raw English keys. BRANCH_MANAGER (multi-branch feature) is   */
/* the manager of ONE branch: branch-scoped read/monitor capabilities   */
/* only — never branch management, never school-wide settings.          */
/*                                                                      */
/* TRAINEE (administrative trainees) is a pure LEARNER role — the       */
/* authorization identity of the متدرب إداري learner category           */
/* (User.learnerCategory = "ADMIN_TRAINEE"). It grants exactly the      */
/* academy learner surfaces (catalog / lessons / exams / own            */
/* certificates) and NEVER any administrative capability: every         */
/* capability predicate below and every service-side role check keeps   */
/* failing closed for it.                                               */
/* ------------------------------------------------------------------ */

export const ROLE_KEYS = [
  "SUPER_ADMIN",
  "DEVELOPMENT_OFFICE_MANAGER",
  "SCHOOL_MANAGER",
  "BRANCH_MANAGER",
  "IT_COORDINATOR",
  "EDUCATIONAL_DEPUTY",
  "EDUCATIONAL_SUPERVISOR",
  "TEACHER",
  "TRAINEE",
] as const;

export type Role = (typeof ROLE_KEYS)[number];

/** User-facing Arabic role labels. */
export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "مدير المنصة",
  DEVELOPMENT_OFFICE_MANAGER: "مدير مكتب التطوير",
  // Official display names (product decision): the SCHOOL_MANAGER is the
  // school's General Manager «المدير العام» (school-wide authority), while
  // BRANCH_MANAGER stays strictly «مدير الفرع» (one branch). Display-only:
  // the technical role keys and every authorization rule are unchanged,
  // and the PRINTED certificate signature title («مدير المدرسة») is a
  // separate document wording — see config/certificates.ts.
  SCHOOL_MANAGER: "المدير العام",
  BRANCH_MANAGER: "مدير الفرع",
  IT_COORDINATOR: "منسق تقنية المعلومات",
  EDUCATIONAL_DEPUTY: "الوكيل التعليمي",
  EDUCATIONAL_SUPERVISOR: "المشرف التربوي",
  TEACHER: "معلم",
  TRAINEE: "متدرب إداري",
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}

/* ------------------------------------------------------------------ */
/* Centralized capabilities — the single source of role semantics.      */
/* Server code must ask these functions instead of comparing role       */
/* strings ad-hoc (no scattered authorization logic).                   */
/* ------------------------------------------------------------------ */

/** Platform-wide administrative area (directory, account management). */
export function canManagePlatform(role: string): boolean {
  return role === "SUPER_ADMIN";
}

/**
 * School-level administration. Office managers AND school managers are
 * structurally confined to their own school by the service layer (their
 * schoolId comes from the DB, never from the client); the platform
 * owner may act across schools where a module explicitly allows it.
 */
export function canAdministerSchool(role: string): boolean {
  return (
    role === "SUPER_ADMIN" ||
    role === "DEVELOPMENT_OFFICE_MANAGER" ||
    role === "SCHOOL_MANAGER"
  );
}

/**
 * School visual-identity management (logo, displayed name, palette).
 * Tenant scope is enforced again in src/lib/branding.ts.
 */
export function canManageSchoolBranding(role: string): boolean {
  return canAdministerSchool(role);
}

/** School-level user management (directory + account creation). */
export function canManageSchoolUsers(role: string): boolean {
  return canAdministerSchool(role);
}

/**
 * Branch management (create/edit branches, assign branch managers).
 * School-level administration ONLY — the BRANCH_MANAGER role is
 * deliberately NOT included: branch managers monitor their own branch,
 * they never create or modify branches.
 */
export function canManageSchoolBranches(role: string): boolean {
  return canAdministerSchool(role);
}

/** Read-only authorized views — never operational mutations. */
export function isReadOnlyRole(role: string): boolean {
  return role === "EDUCATIONAL_DEPUTY";
}

/** Only teachers must verify their email before first sign-in. */
export function requiresEmailVerification(role: string): boolean {
  return role === "TEACHER";
}

/* ------------------------------------------------------------------ */
/* Role-aware navigation                                                */
/* ------------------------------------------------------------------ */

/**
 * Which nav modules each role may see. Unlisted roles see only "home".
 *
 * SCHOOL_MANAGER deliberately mirrors DEVELOPMENT_OFFICE_MANAGER on
 * every school-operational module: the difference between the two roles
 * is TENANT SCOPE and signature identity, never missing pages.
 *
 * Read-only modules for limited roles:
 *   assignments / certificates — SUPER_ADMIN and EDUCATIONAL_SUPERVISOR
 *   get read-only registers (enforced again at page + service level).
 *   school-users — EDUCATIONAL_DEPUTY read-only directory.
 *
 * The supervisor's dashboard is the Home page itself (merged, single
 * source of truth) — there is no separate supervisor dashboard module.
 *
 * IT_COORDINATOR is scoped to EXACTLY its workspace: the academy and
 * reports modules are NOT part of the coordinator's authorization
 * (the academy is a training-consumer surface, reports were never
 * authorized for the role and their link 404'd) — the role keeps home,
 * its two server-enforced IT pages, and the shared
 * messages / my-profile / account-security surfaces.
 */
const NAV_ROLES: Record<string, Role[]> = {
  home: [...ROLE_KEYS],
  // Phase 5 — training academy catalog (published courses, scoped by
  // school; publishing controls live behind separate admin modules).
  // IT_COORDINATOR deliberately excluded — not part of its workspace.
  academy: [
    "SUPER_ADMIN",
    "DEVELOPMENT_OFFICE_MANAGER",
    "SCHOOL_MANAGER",
    "EDUCATIONAL_DEPUTY",
    "EDUCATIONAL_SUPERVISOR",
    "TEACHER",
    "TRAINEE",
  ],
  // Platform + school administration. SCHOOL_MANAGER deliberately NOT
  // listed: the platform-wide schools directory is out of its scope —
  // the manager may only view its OWN school — so the module is hidden
  // from its navigation AND the /schools page guard rejects the role
  // server-side. Its replacement is the dedicated "branches" module:
  // a read-only register of the branches of the manager's own school.
  schools: ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER"],
  // SCHOOL_MANAGER replacement for the schools directory — the branches
  // OF ITS OWN SCHOOL only, read-only (server page re-checks the role
  // + schoolId; a cross-school id can never enter the query).
  branches: ["SCHOOL_MANAGER"],
  // Multi-school branding — school identity management (logo/name/colors)
  "school-branding": ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Phase 4 — user directory (school-scoped for office/school managers)
  users: ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Teacher professional records module — school administration only
  teachers: ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Teacher self-registration links — generated/shared by the school
  // administration pair; SUPER_ADMIN manages any school's links
  "registration-links": ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Branch-manager workspace — strictly branch-scoped pages: the
  // dashboard/reports view (/branch) and the branch users list
  // (/branch/users). Both re-check the role + branch binding
  // server-side; the role NEVER receives school-admin modules.
  "branch-dashboard": ["BRANCH_MANAGER"],
  "branch-users": ["BRANCH_MANAGER"],
  // IT coordinator workspace — the exactly-two server-enforced
  // capabilities (assign teachers / recover accounts); every page and
  // service re-checks the role server-side, this only shapes navigation.
  "it-assignments": ["IT_COORDINATOR"],
  "it-recovery": ["IT_COORDINATOR"],
  // The IT workspace hub (/it): real school-scoped counters + quick
  // entries to the two IT capabilities.
  it: ["IT_COORDINATOR"],
  // Phase 4 — supervisor workspace (assigned teachers only)
  supervision: ["EDUCATIONAL_SUPERVISOR"],
  // Phase 4 — deputy read-only scope overview
  "deputy-overview": ["EDUCATIONAL_DEPUTY"],
  // Batch 3 — deputy read-only school users directory
  "school-users": ["EDUCATIONAL_DEPUTY"],
  // Phase 5 — program + course management (admin trio)
  programs: ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  "course-management": ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Supervisor training workspace — a dedicated, school-scoped mirror
  // of the training lifecycle (courses+builder / assessments / impact).
  // Same service layer, same tenant fences, separate routes so the
  // admin-trio modules keep their own guards untouched. The former
  // "supervisor-dashboard" module merged into the Home page (/) — its
  // widgets render there and /supervision/dashboard redirects to /.
  "supervisor-training": ["EDUCATIONAL_SUPERVISOR"],
  "supervisor-assessments": ["EDUCATIONAL_SUPERVISOR"],
  "supervisor-impact": ["EDUCATIONAL_SUPERVISOR"],
  // Phase 6 — assessments: teachers take them; managers administer;
  // deputies get read-only results inside their scope. Supervisors are
  // intentionally NOT listed: their dedicated supervisor-assessments
  // module (create, publish, results, teacher performance) supersedes
  // the generic read-only view, so the sidebar carries no duplicate
  // entries. The /assessments route and its guards are untouched.
  assessments: [
    "SUPER_ADMIN",
    "DEVELOPMENT_OFFICE_MANAGER",
    "SCHOOL_MANAGER",
    "EDUCATIONAL_DEPUTY",
    "TEACHER",
    "TRAINEE",
  ],
  // Administrative trainees — the dedicated learner dashboard (/trainee):
  // available courses, own courses, completions, own certificates and
  // own progress. No teacher records, no growth, no assignments, no
  // administrative modules — every other module stays closed server-side.
  "trainee-dashboard": ["TRAINEE"],
  // Phase 7 — assignments: managers run them; supervisor sees a
  // read-only register of what targets their assigned teachers;
  // SUPER_ADMIN sees a platform-wide read-only register
  assignments: [
    "SUPER_ADMIN",
    "DEVELOPMENT_OFFICE_MANAGER",
    "SCHOOL_MANAGER",
    "EDUCATIONAL_SUPERVISOR",
  ],
  // Phase 8 — certificates: same split as assignments (managers issue;
  // supervisor + SUPER_ADMIN read-only inside their scope)
  certificates: [
    "SUPER_ADMIN",
    "DEVELOPMENT_OFFICE_MANAGER",
    "SCHOOL_MANAGER",
    "EDUCATIONAL_SUPERVISOR",
  ],
  // IT interface cleanup: no reports entry for the IT coordinator —
  // every other role keeps the module exactly as before.
  reports: [
    "SUPER_ADMIN",
    "DEVELOPMENT_OFFICE_MANAGER",
    "SCHOOL_MANAGER",
    "EDUCATIONAL_DEPUTY",
    "EDUCATIONAL_SUPERVISOR",
    "TEACHER",
  ],
  // Batch 3 — settings is role-aware: platform settings for
  // SUPER_ADMIN, school workspace hub for the school-admin pair
  settings: ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Phase 4 — self-service profile (every role, own data only)
  "my-profile": [...ROLE_KEYS],
  // Batch 2 — supervisor->teacher messaging inbox (everyone reads;
  // composing is scope-checked server-side per role)
  messages: [...ROLE_KEYS],
  // Batch 2 — self-service account security (password/email change)
  "account-security": [...ROLE_KEYS],
  // Batch 2 — yearly training record + archives (school administration)
  "training-archive": ["SUPER_ADMIN", "DEVELOPMENT_OFFICE_MANAGER", "SCHOOL_MANAGER"],
  // Batch 2 — the professional growth board (v48 classification & promotion)
  growth: ["EDUCATIONAL_SUPERVISOR"],
};

/**
 * Module ids visible to a role, computed on the SERVER. Server
 * components pass these serializable ids to client shells, which resolve
 * the full NavItem objects (icons are component references and cannot
 * cross the RSC serialization boundary). Page-level guards remain the
 * real security boundary; this only shapes navigation.
 */
export function navIdsForRole(role: string | undefined): string[] {
  if (!role) return [];
  return Object.entries(NAV_ROLES)
    .filter(([, roles]) => (roles as string[]).includes(role as Role))
    .map(([id]) => id);
}

/* ------------------------------------------------------------------ */
/* Role-aware home route                                                */
/* ------------------------------------------------------------------ */

/**
 * The canonical home route for a role — the single source both the root
 * page (/) and the regression tests resolve against. "/" stays the
 * role-aware dashboard for every pre-existing role (SUPER_ADMIN,
 * office/school managers, supervisors, IT, deputies, branch managers,
 * teachers); TRAINEE is the one role whose home is a dedicated route:
 * the administrative trainee NEVER resolves to the manager dashboard —
 * unknown roles fail closed to "/" (the role-aware dashboard), which
 * then renders the plain RoleDashboard, never manager data.
 */
export function homeRouteForRole(role: string): string {
  return role === "TRAINEE" ? "/trainee" : "/";
}