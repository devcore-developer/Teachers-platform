import { Prisma } from "@prisma/client";

import { PLATFORM_NAME_AR } from "@/config/certificates";
import { db } from "@/lib/db";
import {
  resolveSchoolGeneralManager,
  resolveTeacherBranchSignatory,
} from "@/lib/certificates/signatory";
import { VerifyForm } from "./verify-form";

/**
 * Batch 1 — صفحة التحقق العام من الشهادات (public certificate
 * verification).
 *
 * The QR code printed on every certificate points here
 * (/verify?code=...). Public, no session required — the page exposes
 * ONLY the printed-on-the-sheet facts (holder name, title, school,
 * issue date, effective status, training hours, signatory), the same
 * information the original HTML verifyCertificate showed, and nothing
 * else. Lookup accepts either the 16-char verification code or the
 * MQ-YYYY-XXXXXX serial, dash/space-insensitive, case-insensitive.
 *
 * Premium revision: the result card adopts the ISSUING school's
 * branding (logo + primary brand color accent) so every school's
 * certificates verify inside their own visual identity — read-only
 * public fields only, never internal platform data.
 */
export const dynamic = "force-dynamic";

function normalizeQuery(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

interface VerifiedCertificate {
  certificateNumber: string;
  titleAr: string;
  teacherName: string;
  schoolName: string;
  contentTitle: string | null;
  trainingHours: number | null;
  issuedAt: Date;
  status: string;
  expiresAt: Date | null;
  /** Learner-type SNAPSHOT — decides which signatory set renders:
   *  TEACHER (BM «مدير المدرسة» + optional GM) | ADMIN_TRAINEE (trainer
   *  + GM). Chosen from the certificate row, never from the URL. */
  learnerType: string;
  signatoryName: string | null;
  signatoryTitle: string | null;
  /** TRAINER signature snapshot (ADMIN_TRAINEE certificates only). */
  trainerName: string | null;
  trainerTitle: string | null;
  /** Optional General Manager ADDITIONAL signature — resolved
   * DYNAMICALLY from the issuing school's CURRENT setting + CURRENT
   * active SCHOOL_MANAGER (rendered ONLY when present). */
  gmSignatoryName: string | null;
  gmSignatoryTitle: string | null;
  /** Issuing-school identity for the branded result card. */
  brandColor: string;
  logoUrl: string | null;
}

async function lookup(query: string): Promise<VerifiedCertificate | null> {
  const normalized = normalizeQuery(query);
  if (!normalized) return null;
  const row = await db.certificate.findFirst({
    where: {
      OR: [{ verificationCode: normalized }, { certificateNumber: normalized }],
    },
    select: {
      certificateNumber: true,
      titleAr: true,
      status: true,
      issuedAt: true,
      expiresAt: true,
      teacherId: true,
      schoolId: true,
      holderName: true,
      // TEMPLATE/type switch + trainer snapshot (trainee certificates).
      learnerType: true,
      trainerName: true,
      trainerTitle: true,
      teacher: { select: { name: true } },
      // The DYNAMIC GM switch lives on the certificate's owning school —
      // the CURRENT setting is read at lookup time (the issuance snapshot
      // on the row is audit-only and is deliberately NOT selected here).
      school: {
        select: {
          nameAr: true,
          brandColor: true,
          logoUrl: true,
          showGeneralManagerOnCertificates: true,
        },
      },
      course: { select: { titleAr: true, estimatedHours: true } },
      program: { select: { nameAr: true } },
    },
  });
  if (!row) return null;

  // Signature = the teacher's DIRECTLY assigned Branch Manager through
  // the SAME single rule used by the printed sheet and the issuance
  // gate (validated: active BRANCH_MANAGER of the teacher's own school,
  // title «مدير المدرسة»). TEACHER certificates only — a trainee
  // certificate carries NO Branch Manager signature (its signatories
  // are the trainer snapshot + the General Manager). The GM is NEVER
  // printed here as a substitute; when the holder's account was
  // PERMANENTLY deleted (teacherId nulled) or no valid Branch Manager
  // exists, the signature stays explicitly null and the card degrades
  // honestly.
  const signatory =
    row.learnerType === "ADMIN_TRAINEE"
      ? null
      : row.teacherId
        ? await resolveTeacherBranchSignatory(row.teacherId, row.schoolId)
        : null;

  // Optional General Manager ADDITIONAL signature — DYNAMIC, the SAME
  // rule as the printed sheet and the details page. TEACHER
  // certificates: the owning school's CURRENT
  // showGeneralManagerOnCertificates setting decides. ADMIN_TRAINEE
  // certificates: ALWAYS resolved — the dedicated trainee design
  // requires the GM signature, and the school's teacher-certificate
  // setting never removes it. The signer is always that school's
  // CURRENT active SCHOOL_MANAGER (never another school's, never a
  // fallback role); the stored issuance snapshot is audit-only.
  const gmSettingEnabled =
    row.learnerType === "ADMIN_TRAINEE"
      ? true
      : row.school.showGeneralManagerOnCertificates === true;
  const gm = gmSettingEnabled
    ? await resolveSchoolGeneralManager(row.schoolId)
    : null;

  return {
    certificateNumber: row.certificateNumber,
    titleAr: row.titleAr,
    // holderName snapshot keeps public verification valid after the
    // account row is physically deleted.
    teacherName: row.teacher?.name ?? row.holderName ?? "—",
    schoolName: row.school.nameAr,
    contentTitle: row.course?.titleAr ?? row.program?.nameAr ?? null,
    trainingHours: row.course?.estimatedHours ?? null,
    issuedAt: row.issuedAt,
    status: row.status,
    expiresAt: row.expiresAt,
    signatoryName: signatory?.name ?? null,
    signatoryTitle: signatory?.title ?? null,
    learnerType: row.learnerType,
    trainerName: row.trainerName,
    trainerTitle: row.trainerTitle,
    gmSignatoryName: gm?.name ?? null,
    gmSignatoryTitle: gm?.title ?? null,
    brandColor: row.school.brandColor,
    logoUrl: row.school.logoUrl,
  };
}

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const params = await searchParams;
  const query = (params.code ?? "").trim();

  let result: VerifiedCertificate | null = null;
  let lookupError: string | null = null;
  if (query) {
    try {
      result = await lookup(query);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientInitializationError ||
        error instanceof Prisma.PrismaClientKnownRequestError
      ) {
        lookupError = "تعذر الاتصال بسجل الشهادات — أعد المحاولة بعد قليل";
      } else {
        lookupError = "حدث خطأ غير متوقع أثناء التحقق";
      }
    }
  }

  const expired =
    result?.expiresAt !== null &&
    result?.expiresAt !== undefined &&
    result.expiresAt.getTime() < Date.now();
  const effectiveStatus = result
    ? result.status === "REVOKED"
      ? "REVOKED"
      : expired
        ? "EXPIRED"
        : "ISSUED"
    : null;

  return (
    <main className="flex min-h-screen items-start justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-2xl">
        <header className="text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-[#1D5BD6]">
            {PLATFORM_NAME_AR}
          </p>
          <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
            التحقق من شهادة
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            أدخل رقم الشهادة أو رمز التحقق المطبوع عليها للتأكد من صحتها في
            سجل المنصة.
          </p>
        </header>

        <VerifyForm initialQuery={query} />

        {query && (
          <section className="mt-6">
            {lookupError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-center text-sm font-semibold text-red-700">
                {lookupError}
              </div>
            ) : result ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div
                  className={
                    effectiveStatus === "ISSUED"
                      ? "px-5 py-3 text-sm font-extrabold text-white"
                      : "bg-amber-600 px-5 py-3 text-sm font-extrabold text-white"
                  }
                  style={
                    effectiveStatus === "ISSUED"
                      ? { backgroundColor: result.brandColor }
                      : undefined
                  }
                >
                  {effectiveStatus === "ISSUED"
                    ? "✓ شهادة صحيحة ومسجلة في المنصة"
                    : effectiveStatus === "REVOKED"
                      ? "شهادة مُلغاة — لم تعد سارية"
                      : "شهادة منتهية الصلاحية"}
                </div>
                <div className="flex items-center gap-3 border-b px-5 py-3" style={{ borderColor: `${result.brandColor}33` }}>
                  {result.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={result.logoUrl}
                      alt={result.schoolName}
                      className="h-10 w-10 rounded-full border bg-white object-contain p-0.5"
                      style={{ borderColor: `${result.brandColor}55` }}
                    />
                  ) : null}
                  <div>
                    <p className="text-sm font-extrabold" style={{ color: result.brandColor }}>
                      {result.schoolName}
                    </p>
                    <p className="text-[11px] font-medium text-slate-400">
                      الجهة المانحة لهذه الشهادة
                    </p>
                  </div>
                  <span
                    className={`ms-auto rounded-full px-2.5 py-1 text-[10px] font-extrabold ${
                      result.learnerType === "ADMIN_TRAINEE"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {result.learnerType === "ADMIN_TRAINEE"
                      ? "شهادة متدرب إداري"
                      : "شهادة معلم"}
                  </span>
                </div>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 p-5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-semibold text-slate-400">حامل الشهادة</dt>
                    <dd className="mt-0.5 font-bold text-slate-900">{result.teacherName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-slate-400">رقم الشهادة</dt>
                    <dd className="mt-0.5 font-mono font-bold text-slate-900" dir="ltr">
                      {result.certificateNumber}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold text-slate-400">عنوان الشهادة</dt>
                    <dd className="mt-0.5 font-bold text-slate-900">{result.titleAr}</dd>
                  </div>
                  {result.contentTitle ? (
                    <div>
                      <dt className="text-xs font-semibold text-slate-400">البرنامج التدريبي</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">{result.contentTitle}</dd>
                    </div>
                  ) : null}
                  {typeof result.trainingHours === "number" && result.trainingHours > 0 ? (
                    <div>
                      <dt className="text-xs font-semibold text-slate-400">عدد الساعات التدريبية</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {result.trainingHours} ساعات
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-xs font-semibold text-slate-400">تاريخ الإصدار</dt>
                    <dd className="mt-0.5 font-semibold text-slate-800">
                      {result.issuedAt.toLocaleDateString("ar-SA")}
                    </dd>
                  </div>
                  {result.learnerType === "ADMIN_TRAINEE" ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-semibold text-slate-400">المدرب</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {result.trainerName ?? "لا يتوفر اسم المدرب"}
                        {result.trainerName && result.trainerTitle
                          ? ` — ${result.trainerTitle}`
                          : ""}
                      </dd>
                    </div>
                  ) : (
                    result.signatoryName && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold text-slate-400">توقيع المدرسة</dt>
                        <dd className="mt-0.5 font-semibold text-slate-800">
                          {result.signatoryName}
                          {result.signatoryTitle ? ` — ${result.signatoryTitle}` : ""}
                        </dd>
                      </div>
                    )
                  )}
                  {result.gmSignatoryName && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-semibold text-slate-400">
                        {result.learnerType === "ADMIN_TRAINEE"
                          ? "التوقيع — المدير العام"
                          : "توقيع إضافي — المدير العام"}
                      </dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {result.gmSignatoryName}
                        {result.gmSignatoryTitle ? ` — ${result.gmSignatoryTitle}` : ""}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            ) : (
              <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-center">
                <p className="text-sm font-extrabold text-red-700">
                  لم يتم العثور على شهادة بهذا الرقم في سجل المنصة
                </p>
                <p className="mt-1 text-xs text-red-500">
                  تأكد من إدخال الرمز أو الرقم كما هو مطبوع على الشهادة.
                </p>
              </div>
            )}
          </section>
        )}

        <footer className="mt-8 text-center text-[11px] text-slate-400">
          صفحة تحقق عامة — تعرض بيانات الشهادة المطبوعة فقط دون أي بيانات حساسة.
        </footer>
      </div>
    </main>
  );
}