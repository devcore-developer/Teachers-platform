/**
 * DEDICATED administrative-trainee certificate sheet (A4 landscape).
 *
 * A completely SEPARATE visual identity from the teacher certificate —
 * never a re-titled teacher template:
 *   - emerald/teal deep frame + muted gold inner border + warm cream
 *     wash (the teacher sheet uses the school's brand blue + bright gold
 *     on white),
 *   - fixed document heading «شهادة إتمام تدريب» with the English
 *     subtitle CERTIFICATE OF COMPLETION,
 *   - the institutional witness statement adapts to the certificate's
 *     OWN school (nameAr from the School row — nothing hardcoded),
 *   - exactly TWO signatories: المدرب (the course creator's issuance-
 *     time snapshot) and المدير العام (resolved dynamically from the
 *     trainee's own school at every read — the school's teacher-
 *     certificate setting NEVER removes it). Missing signatories
 *     degrade to honest placeholders — never a wrong name, never a
 *     fallback from another role or school.
 *
 * Print contract: same structural ids as the teacher sheet
 * (#certificate-print-area > .cert-frame-outer > .cert-frame-gold) so
 * the scoped print stylesheet of /certificates/[id]/print sizes it
 * identically (280mm × 193mm, exactly one A4-landscape page).
 *
 * Privacy: the sheet shows the trainee name, school name, certificate
 * number, verification code and the verification URL — never emails,
 * internal ids, scores or notes. The QR encodes the public verification
 * URL only.
 */
import type { CSSProperties } from "react";

import type { CertificateView } from "@/lib/certificates/service";
import {
  PLATFORM_NAME_AR,
  PLATFORM_NAME_EN,
  PLATFORM_SUBTITLE_AR,
} from "@/config/certificates";
import {
  traineeWitnessStatementAr,
  TRAINEE_CERT_EMERALD,
  TRAINEE_CERT_EMERALD_DEEP,
  TRAINEE_CERT_GOLD,
  TRAINEE_CERT_CREAM,
  TRAINEE_CERT_INK,
  TRAINEE_CERT_MUTED,
  TRAINEE_CERT_MAIN_HEADING_AR,
  TRAINEE_CERT_SUBTITLE_EN,
  TRAINEE_GM_HINT_AR,
  TRAINEE_GM_TITLE_AR,
  TRAINEE_LEARNER_LABEL_AR,
  TRAINEE_TRAINER_HINT_AR,
  TRAINEE_TRAINER_TITLE_AR,
} from "@/config/trainee";
import { formatIssueDate } from "@/app/certificates/ui";

/* ------------------------------------------------------------------ */
/* Decorative pieces (inline SVG — pixel-identical printing)            */
/* ------------------------------------------------------------------ */

/** Muted-gold laurel branch flanking the main heading (mirrored). */
function TraineeLaurel({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 36"
      aria-hidden="true"
      className="h-6 w-10 sm:h-7 sm:w-12"
      style={{ transform: flip ? "scaleX(-1)" : undefined }}
    >
      <path
        d="M60 4 C 42 8, 26 16, 15 32"
        fill="none"
        stroke={TRAINEE_CERT_GOLD}
        strokeWidth="2"
        strokeLinecap="round"
      />
      {[
        "M54 5 q -7 -7 -14 -5 q 5 8 14 5",
        "M45 9 q -7 -5 -14 -2 q 6 7 14 2",
        "M37 14 q -8 -4 -14 0 q 7 6 14 0",
        "M29 20 q -8 -3 -13 2 q 8 5 13 -2",
        "M22 26 q -8 -2 -12 4 q 8 4 12 -4",
      ].map((d, i) => (
        <path key={i} d={d} fill={TRAINEE_CERT_GOLD} opacity={0.85} />
      ))}
    </svg>
  );
}

/** Small teal/gold corner diamond ornament. */
function CornerDiamond({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute size-2.5 rotate-45"
      style={{ backgroundColor: color }}
    />
  );
}

/** One trainee signature column (label · name · signing line). */
function TraineeSignatureColumn({
  roleLabel,
  name,
  hint,
  placeholder,
}: {
  roleLabel: string;
  name: string | null;
  hint: string;
  placeholder: string;
}) {
  return (
    <div className="w-full max-w-[200px] text-center">
      <p
        className="text-[11px] font-bold tracking-wide"
        style={{ color: TRAINEE_CERT_EMERALD }}
      >
        {roleLabel}
      </p>
      {name ? (
        <p
          className="cert-sign-name mt-1 truncate text-sm font-extrabold"
          style={{ color: TRAINEE_CERT_INK }}
        >
          {name}
        </p>
      ) : (
        <p
          className="cert-sign-name mt-1 text-xs font-semibold"
          style={{ color: TRAINEE_CERT_MUTED }}
        >
          {placeholder}
        </p>
      )}
      <div
        className="cert-sign-line mx-auto mt-2 w-full border-t-2 border-dashed"
        style={{ borderColor: `${TRAINEE_CERT_GOLD}88` }}
      />
      <p className="mt-1 text-[9px] font-medium" style={{ color: TRAINEE_CERT_MUTED }}>
        {hint}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The trainee sheet                                                    */
/* ------------------------------------------------------------------ */

export function TraineeCertificateSheet({
  view,
  qrDataUrl,
  verifyUrl,
}: {
  view: CertificateView;
  qrDataUrl: string | null;
  verifyUrl: string;
}) {
  const schoolInitial = view.school.nameAr.trim().charAt(0) || "؟";
  const printColors = {
    WebkitPrintColorAdjust: "exact",
    printColorAdjust: "exact",
  } as CSSProperties;

  return (
    <div
      id="certificate-print-area"
      dir="rtl"
      className="cert-sheet mx-auto w-full max-w-5xl overflow-hidden rounded-xl bg-white"
      style={printColors}
    >
      {/* ── Double institutional frame: deep teal outer + muted gold
          inner (the trainee identity — deliberately NOT the teacher
          sheet's brand-blue/bright-gold frame). ── */}
      <div
        className="cert-frame-outer p-[6px]"
        style={{ backgroundColor: TRAINEE_CERT_EMERALD_DEEP }}
      >
        <div
          className="cert-frame-gold relative p-[3px]"
          style={{ backgroundColor: TRAINEE_CERT_GOLD }}
        >
          <div
            className="relative overflow-hidden px-6 py-5 sm:px-9 sm:py-6"
            style={{
              backgroundColor: TRAINEE_CERT_CREAM,
              color: TRAINEE_CERT_INK,
            }}
          >
            <CornerDiamond color={TRAINEE_CERT_GOLD} />
            <span className="absolute right-3 top-3" aria-hidden="true">
              <CornerDiamond color={TRAINEE_CERT_EMERALD} />
            </span>
            <span className="absolute bottom-3 left-3" aria-hidden="true">
              <CornerDiamond color={TRAINEE_CERT_EMERALD} />
            </span>
            <span className="absolute bottom-3 right-3" aria-hidden="true">
              <CornerDiamond color={TRAINEE_CERT_GOLD} />
            </span>
            <span className="absolute left-3 top-3" aria-hidden="true">
              <CornerDiamond color={TRAINEE_CERT_GOLD} />
            </span>

            {/* ── Header band: school identity · development office ── */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3"
              style={{ backgroundColor: TRAINEE_CERT_EMERALD_DEEP }}
            >
              <div className="flex items-center gap-3">
                {view.school.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={view.school.logoUrl}
                    alt={view.school.nameAr}
                    className="size-11 rounded-lg bg-white object-contain p-1"
                  />
                ) : (
                  <span
                    className="flex size-11 items-center justify-center rounded-lg text-lg font-black"
                    style={{ backgroundColor: TRAINEE_CERT_GOLD, color: "#FFFFFF" }}
                  >
                    {schoolInitial}
                  </span>
                )}
                <div>
                  <p className="text-sm font-extrabold" style={{ color: "#FFFFFF" }}>
                    {view.school.nameAr}
                  </p>
                  {view.school.nameEn ? (
                    <p
                      className="text-[10px] font-semibold tracking-wide"
                      style={{ color: `${TRAINEE_CERT_GOLD}` }}
                      dir="ltr"
                    >
                      {view.school.nameEn}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="text-left">
                <p className="text-sm font-black" style={{ color: "#FFFFFF" }}>
                  {PLATFORM_NAME_AR}
                </p>
                <p className="text-[10px] font-semibold" style={{ color: `${TRAINEE_CERT_GOLD}` }}>
                  {PLATFORM_SUBTITLE_AR} · {PLATFORM_NAME_EN}
                </p>
              </div>
            </div>

            {/* ── Fixed document heading (EN subtitle beneath) ── */}
            <div className="mt-5 flex items-center justify-center gap-3">
              <TraineeLaurel />
              <h1
                className="cert-title text-center text-2xl font-black leading-tight sm:text-3xl"
                style={{ color: TRAINEE_CERT_EMERALD_DEEP }}
              >
                {TRAINEE_CERT_MAIN_HEADING_AR}
              </h1>
              <TraineeLaurel flip />
            </div>
            <p
              className="mt-1.5 text-center text-[11px] font-bold tracking-[0.35em]"
              style={{ color: TRAINEE_CERT_GOLD }}
              dir="ltr"
            >
              {TRAINEE_CERT_SUBTITLE_EN}
            </p>

            {/* ── Institutional witness statement (school-adaptive) ── */}
            <p
              className="mx-auto mt-5 max-w-2xl text-center text-[13px] font-semibold leading-relaxed"
              style={{ color: TRAINEE_CERT_INK }}
            >
              {traineeWitnessStatementAr(view.school.nameAr)}
            </p>

            {/* ── Trainee name container ── */}
            <div className="mt-4 flex justify-center">
              <div
                className="w-full max-w-xl rounded-lg border-2 bg-white/70 px-6 py-3 text-center"
                style={{ borderColor: TRAINEE_CERT_EMERALD }}
              >
                <p
                  className="text-[11px] font-bold tracking-wide"
                  style={{ color: TRAINEE_CERT_EMERALD }}
                >
                  {TRAINEE_LEARNER_LABEL_AR}
                </p>
                <p
                  className="cert-trainee-name mt-0.5 text-xl font-black sm:text-2xl"
                  style={{ color: TRAINEE_CERT_INK }}
                >
                  {view.teacherName}
                </p>
              </div>
            </div>

            {/* ── Course title ── */}
            <p className="mt-4 text-center text-sm font-bold" style={{ color: TRAINEE_CERT_INK }}>
              الدورة التدريبية:{" "}
              <span className="font-extrabold" style={{ color: TRAINEE_CERT_EMERALD_DEEP }}>
                {view.contentTitle ?? "—"}
              </span>
            </p>

            {/* ── TWO-cell info strip (completion date · training hours) ── */}
            <div
              className="mx-auto mt-4 grid max-w-2xl grid-cols-1 overflow-hidden rounded-lg border sm:grid-cols-2"
              style={{ borderColor: `${TRAINEE_CERT_EMERALD}55` }}
            >
              <div
                className="flex items-center justify-center gap-2 px-4 py-2.5 sm:border-l"
                style={{ borderColor: `${TRAINEE_CERT_EMERALD}33` }}
              >
                <span className="text-[11px] font-bold" style={{ color: TRAINEE_CERT_EMERALD }}>
                  تاريخ الإتمام
                </span>
                <span className="text-xs font-extrabold" style={{ color: TRAINEE_CERT_INK }}>
                  {formatIssueDate(view.issuedAt)}
                </span>
              </div>
              <div
                className="flex items-center justify-center gap-2 border-t px-4 py-2.5 sm:border-t-0"
                style={{ borderColor: `${TRAINEE_CERT_EMERALD}33` }}
              >
                <span className="text-[11px] font-bold" style={{ color: TRAINEE_CERT_EMERALD }}>
                  الساعات التدريبية
                </span>
                <span className="text-xs font-extrabold" style={{ color: TRAINEE_CERT_INK }}>
                  {view.trainingHours !== null ? `${view.trainingHours} ساعة` : "—"}
                </span>
              </div>
            </div>

            {/* ── Bottom rail (RTL): المدرب (right) · QR (center) ·
                المدير العام (left) — exactly TWO signatories; missing
                ones degrade to the honest placeholder. ── */}
            <div
              className="cert-bottom relative z-10 mt-5 grid grid-cols-1 items-end gap-y-4 border-t pt-4 sm:grid-cols-[1fr_auto_1fr]"
              style={{ borderColor: `${TRAINEE_CERT_GOLD}66` }}
            >
              {/* TRAINER — the course creator's issuance-time snapshot;
                  never the GM, never a supervisor, never fabricated. */}
              <div className="flex justify-center">
                <TraineeSignatureColumn
                  roleLabel={view.trainerTitle ?? TRAINEE_TRAINER_TITLE_AR}
                  name={view.trainerName}
                  hint={TRAINEE_TRAINER_HINT_AR}
                  placeholder="لا يتوفر اسم المدرب"
                />
              </div>

              {/* QR verification — public URL only */}
              <div className="flex flex-col items-center gap-1">
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt="رمز التحقق من الشهادة"
                    className="size-[72px]"
                  />
                ) : (
                  <div
                    className="flex size-[72px] items-center justify-center rounded border text-[9px] font-bold"
                    style={{ borderColor: TRAINEE_CERT_MUTED, color: TRAINEE_CERT_MUTED }}
                  >
                    رمز التحقق
                  </div>
                )}
                <p className="text-[9px] font-bold" style={{ color: TRAINEE_CERT_EMERALD }}>
                  امسح الرمز للتحقق من الشهادة
                </p>
              </div>

              {/* GENERAL MANAGER — DYNAMIC: the trainee's OWN school's
                  CURRENT active SCHOOL_MANAGER, resolved at every read.
                  The school's teacher-certificate setting NEVER removes
                  this signature; missing GM → honest placeholder, never
                  a fallback role or another school's manager. */}
              <div className="flex justify-center">
                <TraineeSignatureColumn
                  roleLabel={TRAINEE_GM_TITLE_AR}
                  name={view.generalManagerSignatoryName}
                  hint={TRAINEE_GM_HINT_AR}
                  placeholder="بانتظار إسناد المدير العام"
                />
              </div>
            </div>

            {/* ── Footer: identity numbers + verification URL ── */}
            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t px-1 pt-2.5 text-[9px] font-semibold"
              style={{ borderColor: `${TRAINEE_CERT_GOLD}55`, color: TRAINEE_CERT_MUTED }}
            >
              <span>
                رقم الشهادة:{" "}
                <span dir="ltr" className="font-extrabold" style={{ color: TRAINEE_CERT_INK }}>
                  {view.certificateNumber}
                </span>
              </span>
              <span>
                رمز التحقق:{" "}
                <span dir="ltr" className="font-extrabold" style={{ color: TRAINEE_CERT_INK }}>
                  {view.verificationCodeGrouped}
                </span>
              </span>
              <span dir="ltr" className="max-w-[240px] truncate font-medium">
                {verifyUrl}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}