/**
 * Phase 8 — canonical keys, numeric limits and Arabic UI labels for
 * certificates, verification and professional growth.
 *
 * SQLite has no enums: every persisted status is a canonical English
 * string from this file, validated with Zod on every write. All
 * user-visible text lives here (UI is Arabic, code is English).
 */

/* ------------------------------------------------------------------ */
/* Pagination & caps                                                    */
/* ------------------------------------------------------------------ */

export const CERTIFICATES_PAGE_SIZE = 10;
export const MAX_CERT_TITLE_LENGTH = 200;
export const MAX_CERT_DESCRIPTION_LENGTH = 2000;
export const MAX_REVOCATION_REASON_LENGTH = 500;
export const MAX_VERIFICATION_QUERY_LENGTH = 100;

/** Cap on the roster list (school-scale data; keeps queries bounded). */
export const GROWTH_ROSTER_LIMIT = 200;
/** Cap on the per-teacher history timeline. */
export const GROWTH_HISTORY_LIMIT = 60;
/** Cap on platform-wide school rows in the Super Admin aggregate. */
export const PLATFORM_SCHOOLS_LIMIT = 50;
/** Cap on scanned courses for the "eligible awaiting issuance" metric. */
export const METRICS_COURSES_LIMIT = 100;

/* ------------------------------------------------------------------ */
/* Identifier generation (server-side only, never client-trusted)       */
/* ------------------------------------------------------------------ */

/**
 * Crockford base32 without the ambiguous I/L/O/U — safe to read aloud
 * or print on a certificate. 256 % 32 === 0 so byte%len has no bias.
 */
export const CERTIFICATE_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Verification code: 16 chars (~80 bits) — collision-resistant. */
export const VERIFICATION_CODE_LENGTH = 16;

/**
 * Certificate number: MQ-YYYY-XXXXXX (6 random chars + year guard).
 * The «MQ» serial prefix is a data-level identifier of ALREADY ISSUED
 * certificates — it is deliberately kept unchanged so existing numbers
 * and verification lookups stay stable. It is NOT a display name and
 * never appears on the printed sheet.
 */
export const CERT_NUMBER_RANDOM_LENGTH = 6;
export const CERT_NUMBER_PREFIX = "MQ";

/** Retry budget when the DB unique constraint rejects a generated id. */
export const IDENTIFIER_GENERATION_ATTEMPTS = 5;

/* ------------------------------------------------------------------ */
/* Canonical keys                                                       */
/* ------------------------------------------------------------------ */

/** Persisted certificate lifecycle states. */
export const CERTIFICATE_STATUSES = ["ISSUED", "REVOKED"] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

/** Derived display states (EXPIRED is computed from expiresAt, never stored). */
export const CERTIFICATE_EFFECTIVE_STATUSES = [
  "ISSUED",
  "REVOKED",
  "EXPIRED",
] as const;
export type CertificateEffectiveStatus =
  (typeof CERTIFICATE_EFFECTIVE_STATUSES)[number];

/** Audit event types (append-only CertificateEvent rows). */
export const CERTIFICATE_EVENT_TYPES = ["ISSUED", "REVOKED"] as const;
export type CertificateEventType = (typeof CERTIFICATE_EVENT_TYPES)[number];

/** The qualifying content a certificate may reference. */
export const CERT_CONTENT_TYPES = ["COURSE", "PROGRAM"] as const;
export type CertContentType = (typeof CERT_CONTENT_TYPES)[number];

/** Eligibility rule keys (stable keys persisted in the criteria snapshot). */
export const ELIGIBILITY_RULE_KEYS = [
  "ENROLLMENT",
  "ASSESSMENTS",
] as const;
export type EligibilityRuleKey = (typeof ELIGIBILITY_RULE_KEYS)[number];

/* ------------------------------------------------------------------ */
/* Arabic labels                                                        */
/* ------------------------------------------------------------------ */

export const CERTIFICATE_STATUS_LABELS: Record<CertificateStatus, string> = {
  ISSUED: "صادرة",
  REVOKED: "مُلغاة",
};

export const CERTIFICATE_STATUS_CLASSES: Record<CertificateStatus, string> = {
  ISSUED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REVOKED: "bg-red-50 text-red-700 border-red-200",
};

export const EFFECTIVE_STATUS_LABELS: Record<CertificateEffectiveStatus, string> = {
  ISSUED: "صادرة وسارية",
  REVOKED: "مُلغاة",
  EXPIRED: "منتهية الصلاحية",
};

export const EFFECTIVE_STATUS_CLASSES: Record<CertificateEffectiveStatus, string> = {
  ISSUED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REVOKED: "bg-red-50 text-red-700 border-red-200",
  EXPIRED: "bg-amber-50 text-amber-700 border-amber-200",
};

export const CERT_CONTENT_TYPE_LABELS: Record<CertContentType, string> = {
  COURSE: "دورة تدريبية",
  PROGRAM: "برنامج تدريبي",
};

export const ELIGIBILITY_RULE_LABELS: Record<EligibilityRuleKey, string> = {
  ENROLLMENT: "الالتحاق بالمحتوى التدريبي",
  ASSESSMENTS: "اجتياز التقييمات المرتبطة",
};

/** Issuing-authority labels snapshot (stored on the certificate). */
export const ISSUER_ROLE_LABELS: Record<string, string> = {
  DEVELOPMENT_OFFICE_MANAGER: "مدير مكتب التطوير",
  SCHOOL_MANAGER: "المدير العام",
  SUPER_ADMIN: "الإدارة العامة للمنصة",
};

/** Audit event type labels (certificate detail timeline). */
export const CERTIFICATE_EVENT_TYPE_LABELS: Record<string, string> = {
  ISSUED: "إصدار",
  REVOKED: "إلغاء",
};

/** Growth history event type labels (display only). */
export const GROWTH_EVENT_TYPE_LABELS: Record<string, string> = {
  ENROLLMENT: "التحاق",
  ASSESSMENT: "تقييم",
  ASSIGNMENT: "تكليف",
  CERTIFICATE: "شهادة",
};

/**
 * Platform identity — «منارة» is the PLATFORM (a multi-school product
 * operated by «مكتب التطوير التربوي»). It is NOT a school name: school
 * identity (قرطبة، النهضة النموذجية، الأندلس…) always comes dynamically
 * from the certificate's School row (view.school.nameAr / logoUrl).
 * Never append a school name to this constant anywhere.
 */
export const PLATFORM_NAME_AR = "منارة";

/** Operator line printed under the platform name on the sheet. */
export const PLATFORM_SUBTITLE_AR = "مكتب التطوير التربوي";

/** Restrained gold accent used by the premium certificate sheet. */
export const CERTIFICATE_GOLD = "#C9A227";

/** Brand fallback (matches School.brandColor default). */
export const DEFAULT_BRAND_COLOR = "#1D5BD6";

/* ------------------------------------------------------------------ */
/* Premium sheet — certificate wording                                  */
/*                                                                      */
/* The printed wording lives here so a school/operator can customize    */
/* it in ONE place without touching the sheet component. The school     */
/* name inside sentences is NEVER hardcoded here — the sheet injects    */
/* view.school.nameAr dynamically at render time.                       */
/* ------------------------------------------------------------------ */

/** The dominant certificate heading. */
export const CERT_TITLE_AR = "شهادة إتمام تدريب";

/**
 * Institutional statement printed above the recipient name (exact
 * operator wording — the development office of مدارس قرطبة الأهلية).
 * The recipient line ends with «المعلم / المعلمة» and the name box
 * follows, so no extra label is printed inside the box.
 */
export const CERT_INSTITUTIONAL_STATEMENT_AR =
  "يشهد مكتب التطوير التربوي بمدارس قرطبة الأهلية بأن المعلم / المعلمة";

/**
 * Completion statements — the grammatical form is chosen SERVER-SIDE
 * (getCertificateView) from the only gender data the platform keeps:
 * the teacher's branch classification (gendersCsv). Boys-only branch →
 * masculine, girls-only branch → feminine, mixed/unknown → the neutral
 * «قد اجتاز / اجتازت» form. Never hardcoded to one form on the sheet.
 */
export const CERT_COMPLETION_MASCULINE_AR =
  "قد اجتاز جميع متطلبات الدورة التدريبية";
export const CERT_COMPLETION_FEMININE_AR =
  "اجتازت جميع متطلبات الدورة التدريبية";
export const CERT_COMPLETION_NEUTRAL_AR =
  "قد اجتاز / اجتازت جميع متطلبات الدورة التدريبية";

/**
 * The printed job title of the school-management signature position —
 * intentionally «مدير المدرسة» even though the SIGNER is the teacher's
 * BRANCH_MANAGER (platform label «مدير الفرع»). A document title, not a
 * role label; the technical roles and permissions are untouched.
 */
export const CERT_SCHOOL_SIGNATURE_TITLE_AR = "مدير المدرسة";

/**
 * The printed job title of the OPTIONAL General Manager signature block
 * (school-level opt-in setting showGeneralManagerOnCertificates). The
 * signer is the school's active SCHOOL_MANAGER whose platform label is
 * already «المدير العام» — the printed title matches it. A separate
 * ADDITIONAL signature: it never appears in the «مدير المدرسة» position
 * and is never a substitute for the Branch Manager rule.
 */
export const CERT_GENERAL_MANAGER_TITLE_AR = "المدير العام";

/** School-setting label — «إظهار اسم المدير العام على الشهادات». */
export const CERT_GM_SETTING_LABEL_AR = "إظهار اسم المدير العام على الشهادات";

/** School-setting description shown under the toggle. */
export const CERT_GM_SETTING_DESCRIPTION_AR =
  "عند التفعيل، يظهر اسم المدير العام كتوقيع إضافي على شهادات المدرسة.";

/** English institutional names for the header columns. */
export const DEV_OFFICE_NAME_EN = "Educational Development Office";
export const PLATFORM_NAME_EN = "Manara Digital Training Platform";

/** Deep institutional ink for the recipient name / body typography. */
export const CERT_INK = "#102F55";