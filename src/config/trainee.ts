/**
 * Administrative trainees (متدرب إداري) — canonical keys, Arabic labels
 * and the dedicated certificate copy.
 *
 * Learner categories are deliberately SEPARATE from authentication
 * roles: User.learnerCategory classifies the LEARNER (TEACHER default |
 * ADMIN_TRAINEE) while User.role carries the authorization identity
 * ("TRAINEE" for trainee accounts). The certificate keeps its OWN
 * learner-type snapshot (Certificate.learnerType) so the template is
 * selected from the row, never from the URL or a client choice.
 *
 * SQLite has no enums: every persisted value is a canonical English key
 * validated with Zod on write. All user-visible text lives here (UI is
 * Arabic, code is English).
 */

/** User learner categories (persisted in users.learnerCategory). */
export const LEARNER_CATEGORIES = ["TEACHER", "ADMIN_TRAINEE"] as const;
export type LearnerCategory = (typeof LEARNER_CATEGORIES)[number];

export const LEARNER_CATEGORY_LABELS: Record<LearnerCategory, string> = {
  TEACHER: "معلم",
  ADMIN_TRAINEE: "متدرب إداري",
};

export function learnerCategoryLabel(category: string): string {
  return LEARNER_CATEGORY_LABELS[category as LearnerCategory] ?? category;
}

/** Certificate learner-type snapshot (persisted in certificates.learnerType). */
export const CERT_LEARNER_TYPES = ["TEACHER", "ADMIN_TRAINEE"] as const;
export type CertLearnerType = (typeof CERT_LEARNER_TYPES)[number];

/** The registration-time learner choice offered on the school link. */
export const REGISTRATION_LEARNER_CHOICES = [
  "TEACHER",
  "ADMIN_TRAINEE",
] as const;
export type RegistrationLearnerChoice =
  (typeof REGISTRATION_LEARNER_CHOICES)[number];

/* ------------------------------------------------------------------ */
/* Trainee certificate copy — FIXED document wording (the school name   */
/* is interpolated at render time from the certificate's own school     */
/* branding; nothing school-specific is ever hardcoded here).           */
/* ------------------------------------------------------------------ */

export const TRAINEE_CERT_MAIN_HEADING_AR = "شهادة إتمام تدريب";
export const TRAINEE_CERT_SUBTITLE_EN = "CERTIFICATE OF COMPLETION";
export const TRAINEE_LEARNER_LABEL_AR = "المتدرب";
/** Printed signature titles on the trainee sheet. */
export const TRAINEE_TRAINER_TITLE_AR = "المدرب";
export const TRAINEE_GM_TITLE_AR = "المدير العام";
export const TRAINEE_TRAINER_HINT_AR = "إعداد وتدريب";
export const TRAINEE_GM_HINT_AR = "التوقيع والاعتماد";

/**
 * Institutional witness statement — the school name rides on the
 * certificate's own School row (existing branding configuration).
 */
export function traineeWitnessStatementAr(schoolNameAr: string): string {
  return `يشهد مكتب التطوير التربوي بـ${schoolNameAr} بأن المتدرب المذكور أدناه قد اجتاز جميع متطلبات الدورة التدريبية التالية`;
}

/** Registration helper copy — the two-card choice on the school link. */
export const REGISTRATION_CHOICE_TEACHER_TITLE_AR = "معلم";
export const REGISTRATION_CHOICE_TEACHER_DESC_AR =
  "حساب معلم كامل مع ملف مهني وتكليف لاحق لفرع ومشرف تربوي من منسق تقنية المعلومات.";
export const REGISTRATION_CHOICE_TRAINEE_TITLE_AR = "متدرب إداري";
export const REGISTRATION_CHOICE_TRAINEE_DESC_AR =
  "حساب تدريب للموظفين الإداريين — دورات واختبارات وشهادات، دون ملف معلم أو مشرف تربوي أو مدير فرع.";

/* ------------------------------------------------------------------ */
/* Trainee certificate palette — a VISUAL IDENTITY deliberately distinct */
/* from the teacher certificate (brand blue + gold there; emerald/teal   */
/* + muted gold + warm neutrals here). Inline hex styles only — the      */
/* printed page is pixel-faithful regardless of screen theme.            */
/* ------------------------------------------------------------------ */

/** Deep teal — outer frame + header band. */
export const TRAINEE_CERT_EMERALD_DEEP = "#11433B";
/** Primary emerald/teal — borders, role labels, accents. */
export const TRAINEE_CERT_EMERALD = "#0F766E";
/** Muted gold — inner frame, diamonds, subtitle. */
export const TRAINEE_CERT_GOLD = "#C19A3D";
/** Warm neutral — sheet background wash. */
export const TRAINEE_CERT_CREAM = "#FBF8F1";
/** Warm ink — body text. */
export const TRAINEE_CERT_INK = "#22302B";
/** Honest-placeholder tone (missing signatory). */
export const TRAINEE_CERT_MUTED = "#94A3A0";