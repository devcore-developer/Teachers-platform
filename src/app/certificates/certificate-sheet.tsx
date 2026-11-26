/**
 * Client-approved reference design (2026-11) — the printable
 * certificate sheet (A4 landscape), reproduced 1:1 from the artwork:
 *
 *   · DOUBLE FRAME: a thick school-brand blue outer border with a thin
 *     gold hairline frame inset inside it (gold diamond studs on the
 *     four corners of the gold frame);
 *   · THREE-PART HEADER (RTL): the school identity with a gold sparkle
 *     (rightmost) and the school's circular logo beside its name · the
 *     development office with a ring icon (center) · the blue «منارة»
 *     platform badge with a white star medallion (leftmost);
 *   · COMPLETION EMBLEM: a filled brand medallion carrying a gold star,
 *     hugged by two mirrored gold laurel branches (deterministic SVG
 *     geometry — identical on every print), above the dominant Arabic
 *     title and its letter-spaced gold English subtitle;
 *   · RECIPIENT: the attestation sentence (school name injected from
 *     the School row), the huge recipient name — NO box — then a gold
 *     divider with a diamond stud, the completion assertion and the
 *     program title («…»);
 *   · INFORMATION STRIP: three cells on a soft gray panel — completion
 *     date (right) · training hours in proper Arabic plurals (center) ·
 *     training venue (left) — labels in gold, values in institutional
 *     ink, no icons;
 *   · BOTTOM ROW above a hairline rule: school-manager signature
 *     (right) · QR verification block (center) · supervisor signature
 *     (left) — the printed school seal of the previous revision is
 *     dropped per the reference design, and a faint emblem watermark
 *     sits behind the middle of the sheet.
 *
 * Identity rules (critical, unchanged):
 *   - Platform identity = «منارة» (PLATFORM_NAME_AR) — never a school
 *     name, and never the legacy «منارة قرطبة» compound.
 *   - School identity = the certificate's own School row (nameAr /
 *     nameEn / logoUrl / brand colors) loaded dynamically by the
 *     service layer. Nothing about any school is hardcoded here; the
 *     SAME template renders every school correctly.
 *   - Supervisor = the teacher's CURRENT explicit supervisor
 *     (supervisorName) — never fabricated; when absent the column
 *     degrades to an honest, elegant placeholder.
 *   - Manager signature = the issuance-time snapshot
 *     (schoolSignatoryName/Title) — historical certificates never
 *     change when the manager account is renamed or replaced.
 *
 * All brand colors are applied as INLINE hex styles (never CSS vars)
 * so the printed page is pixel-faithful regardless of screen theme;
 * print-color-adjust: exact keeps the frame/badge fills on paper.
 *
 * Privacy (unchanged): the sheet shows the teacher name, school name,
 * and the QR verification payload — never emails, internal ids, scores
 * or notes. The QR encodes the public verification URL only.
 */
import type { CSSProperties, ReactElement } from "react";

import type { CertificateView } from "@/lib/certificates/service";
import {
  CERT_ASSERT_AR,
  CERT_ATTEST_AR,
  CERT_INK,
  CERT_TITLE_AR,
  CERT_TITLE_EN,
  CERT_TRAINING_VENUE_AR,
  CERTIFICATE_GOLD,
  DEFAULT_BRAND_COLOR,
  DEV_OFFICE_NAME_EN,
  PLATFORM_NAME_AR,
  PLATFORM_NAME_EN,
  PLATFORM_SUBTITLE_AR,
} from "@/config/certificates";
import { formatIssueDate } from "@/app/certificates/ui";

/* ------------------------------------------------------------------ */
/* Text helpers                                                         */
/* ------------------------------------------------------------------ */

/** Training hours in proper Arabic plurals (2 → «ساعتان», 3-10 → ساعات). */
function formatHoursAr(hours: number | null): string {
  if (typeof hours !== "number" || hours <= 0) return "—";
  if (hours === 1) return "ساعة واحدة";
  if (hours === 2) return "ساعتان";
  if (hours <= 10) return `${hours} ساعات`;
  return `${hours} ساعة`;
}

/* ------------------------------------------------------------------ */
/* Decorative SVG pieces (inline so printing is pixel-identical)        */
/* ------------------------------------------------------------------ */

/** Gold four-point sparkle beside the school identity (header, right). */
function Sparkle({ gold }: { gold: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden>
      <path
        d="M12 2c.9 4.9 2.1 6.1 7 7-4.9.9-6.1 2.1-7 7-.9-4.9-2.1-6.1-7-7 4.9-.9 6.1-2.1 7-7Z"
        fill={gold}
      />
    </svg>
  );
}

/** Small five-point star (badge medallion / watermark). */
function StarPath({ fill }: { fill: string }) {
  return (
    <path
      d="M0 -12 L2.82 -3.88 L11.41 -3.71 L4.56 1.48 L7.05 9.71 L0 4.8 L-7.05 9.71 L-4.56 1.48 L-11.41 -3.71 L-2.82 -3.88 Z"
      fill={fill}
    />
  );
}

/**
 * The completion emblem — a filled brand medallion with a gold star,
 * flanked by two mirrored gold laurel branches. Leaf geometry is pure
 * deterministic math along an elliptical arc, so every render (screen
 * or print) is identical.
 */
function WreathEmblem({ brand, gold }: { brand: string; gold: string }) {
  const CX = 130;
  const CY = 52;
  const AX = 40; // horizontal reach of each branch
  const BY = 48; // vertical reach
  const A0 = 16; // arc start (bottom, degrees)
  const A1 = 112; // arc end (top)

  const point = (side: number, deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return {
      x: CX + side * AX * Math.sin(rad),
      y: CY + BY * Math.cos(rad),
    };
  };

  const stemPath = (side: number) => {
    const steps: string[] = [];
    for (let i = 0; i <= 10; i++) {
      const p = point(side, A0 + ((A1 - A0) * i) / 10);
      steps.push(`${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return steps.join(" ");
  };

  const leaves = (side: number): ReactElement[] => {
    const nodes: ReactElement[] = [];
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const rad = ((A0 + (A1 - A0) * t) * Math.PI) / 180;
      const p = point(side, A0 + (A1 - A0) * t);
      // tangent of the arc at this point, then alternate leaves on both
      // sides of the stem, tapering toward the tip
      const tangent =
        (Math.atan2(-BY * Math.sin(rad), side * AX * Math.cos(rad)) * 180) /
        Math.PI;
      const flip = i % 2 === 0 ? -1 : 1;
      const rot = tangent + flip * 26;
      const perp = ((tangent + 90) * Math.PI) / 180;
      const ox = flip * 4.5 * Math.cos(perp);
      const oy = flip * 4.5 * Math.sin(perp);
      const s = 0.95 - t * 0.3;
      const cx = p.x + ox;
      const cy = p.y + oy;
      nodes.push(
        <ellipse
          key={`${side}-${i}`}
          cx={cx.toFixed(1)}
          cy={cy.toFixed(1)}
          rx={(8.6 * s).toFixed(2)}
          ry={(3.3 * s).toFixed(2)}
          fill={gold}
          opacity={0.95}
          transform={`rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})`}
        />
      );
    }
    return nodes;
  };

  return (
    <svg
      viewBox="0 0 260 104"
      aria-hidden
      className="cert-emblem mx-auto h-[80px] w-[200px]"
    >
      {[-1, 1].map((side) => (
        <g key={side}>
          <path
            d={stemPath(side)}
            fill="none"
            stroke={gold}
            strokeWidth="2"
            strokeLinecap="round"
            opacity={0.9}
          />
          {leaves(side)}
        </g>
      ))}
      {/* medallion: gold hairline ring + brand disc + white inner ring + star */}
      <circle cx={CX} cy={CY} r={37.5} fill="none" stroke={gold} strokeWidth="1.3" opacity={0.8} />
      <circle cx={CX} cy={CY} r={33} fill={brand} />
      <circle cx={CX} cy={CY} r={27} fill="none" stroke="#FFFFFF" strokeWidth="1" opacity={0.35} />
      <g transform={`translate(${CX} ${CY}) scale(1.5)`}>
        <StarPath fill={gold} />
      </g>
    </svg>
  );
}

/** Faint emblem watermark behind the middle of the sheet. */
function Watermark({ brand }: { brand: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden
      className="cert-watermark pointer-events-none absolute left-1/2 top-1/2 h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2 opacity-[0.05]"
    >
      <circle cx="60" cy="60" r="50" fill="none" stroke={brand} strokeWidth="3" />
      <circle cx="60" cy="60" r="42" fill="none" stroke={brand} strokeWidth="1.5" />
      <g transform="translate(60 60) scale(2.2)">
        <StarPath fill={brand} />
      </g>
    </svg>
  );
}

/** One signature column (role label · name · signing line · caption). */
function SignatureColumn({
  roleLabel,
  name,
  hint,
  brand,
}: {
  roleLabel: string;
  name: string | null;
  hint: string;
  brand: string;
}) {
  return (
    <div className="cert-signature w-full max-w-[200px] text-center">
      <p className="text-[11px] font-bold tracking-wide" style={{ color: brand }}>
        {roleLabel}
      </p>
      {name ? (
        <p className="cert-sign-name mt-1 truncate text-lg font-extrabold" style={{ color: CERT_INK }}>
          {name}
        </p>
      ) : (
        <p className="cert-sign-name mt-1 text-xs font-semibold text-slate-400">
          يُستكمل عند الإسناد
        </p>
      )}
      <div className="cert-sign-line mx-auto mt-2 w-full border-t border-slate-300" />
      <p className="mt-1 text-[9px] font-medium text-slate-400">{hint}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The sheet                                                            */
/* ------------------------------------------------------------------ */

export function CertificateSheet({
  view,
  qrDataUrl,
  verifyUrl,
}: {
  view: CertificateView;
  qrDataUrl: string | null;
  verifyUrl: string;
}) {
  const brand = view.school.brandColor || DEFAULT_BRAND_COLOR;
  const gold = view.school.brandColorAccent ?? CERTIFICATE_GOLD;
  const schoolInitial = view.school.nameAr.trim().charAt(0) || "؟";

  const attest = CERT_ATTEST_AR.replace("{school}", view.school.nameAr);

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
      {/* Outer frame — the school's primary brand border (thick) */}
      <div className="cert-frame-outer border-[9px] p-[7px]" style={{ borderColor: brand }}>
        {/* Inner gold hairline frame */}
        <div className="cert-frame-gold relative border-[1.5px]" style={{ borderColor: gold }}>
          {/* gold diamond studs on the four corners of the gold frame */}
          <span aria-hidden className="absolute -top-[4.5px] -right-[4.5px] size-2.5 rotate-45" style={{ backgroundColor: gold }} />
          <span aria-hidden className="absolute -top-[4.5px] -left-[4.5px] size-2.5 rotate-45" style={{ backgroundColor: gold }} />
          <span aria-hidden className="absolute -bottom-[4.5px] -right-[4.5px] size-2.5 rotate-45" style={{ backgroundColor: gold }} />
          <span aria-hidden className="absolute -bottom-[4.5px] -left-[4.5px] size-2.5 rotate-45" style={{ backgroundColor: gold }} />

          {/* content */}
          <div className="cert-frame-inner relative overflow-hidden bg-white px-6 pb-5 pt-5 sm:px-9">
            <Watermark brand={brand} />

            {/* ── Header: school (right) · development office (center) · platform badge (left) ── */}
            <div className="cert-head relative z-10 flex items-center justify-between gap-3">
              {/* school identity — dynamically from the certificate's School row */}
              <div className="flex items-center gap-2.5">
                <Sparkle gold={gold} />
                {view.school.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={view.school.logoUrl}
                    alt={view.school.nameAr}
                    className="cert-logo-fallback h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 bg-white object-cover object-center"
                    style={{ borderColor: `${brand}55` }}
                  />
                ) : (
                  <div
                    className="cert-logo-fallback flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl font-bold text-white"
                    style={{ backgroundColor: brand }}
                    aria-hidden
                  >
                    {schoolInitial}
                  </div>
                )}
                <div className="text-right">
                  <p className="text-lg font-extrabold leading-6" style={{ color: CERT_INK }}>
                    {view.school.nameAr}
                  </p>
                  {view.school.nameEn ? (
                    <p dir="ltr" className="text-left text-[10px] font-semibold text-slate-500">
                      {view.school.nameEn}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* development office — operator identity */}
              <div className="flex items-center gap-2.5">
                <div className="text-right">
                  <p className="text-sm font-extrabold leading-5" style={{ color: CERT_INK }}>
                    {PLATFORM_SUBTITLE_AR}
                  </p>
                  <p dir="ltr" className="text-left text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">
                    {DEV_OFFICE_NAME_EN}
                  </p>
                </div>
                <div
                  className="flex size-9 shrink-0 items-center justify-center rounded-full border-2 bg-white"
                  style={{ borderColor: gold }}
                >
                  <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke={brand} strokeWidth="2" aria-hidden>
                    <path d="M3 21h18M5 21V8l7-4 7 4v13" strokeLinejoin="round" />
                    <path d="M9 21v-5a3 3 0 0 1 6 0v5" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>

              {/* platform banner — the school's primary brand color */}
              <div
                className="cert-banner flex items-center gap-2.5 rounded-[10px] px-3.5 py-1.5 text-white shadow-sm"
                style={{ backgroundColor: brand }}
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white">
                  <svg viewBox="-13 -13 26 26" className="size-[18px]" aria-hidden>
                    <StarPath fill={brand} />
                  </svg>
                </div>
                <div>
                  <p className="text-lg font-extrabold leading-5">{PLATFORM_NAME_AR}</p>
                  <p dir="ltr" className="text-left text-[8px] font-semibold uppercase tracking-widest text-white/85">
                    {PLATFORM_NAME_EN}
                  </p>
                </div>
              </div>
            </div>

            {/* ── Completion emblem: laurel-hugged medallion ── */}
            <div className="cert-emblem-wrap relative z-10 mt-3">
              <WreathEmblem brand={brand} gold={gold} />
            </div>

            {/* ── Main title + gold English subtitle ── */}
            <h1
              className="cert-title relative z-10 mt-1 text-center text-[2.6rem] font-extrabold leading-tight"
              style={{ color: brand }}
            >
              {CERT_TITLE_AR}
            </h1>
            <p
              dir="ltr"
              className="cert-subtitle-en relative z-10 mt-1 text-center text-[11px] font-bold uppercase tracking-[0.3em]"
              style={{ color: gold }}
            >
              {CERT_TITLE_EN}
            </p>

            {/* ── Attestation + recipient name (no box) ── */}
            <p className="cert-attest relative z-10 mt-4 text-center text-[15px] font-medium text-slate-600">
              {attest}
            </p>
            <p
              className="cert-name relative z-10 mt-1.5 break-words text-center text-[2.75rem] font-extrabold leading-[1.15]"
              style={{ color: CERT_INK }}
            >
              {view.teacherName}
            </p>

            {/* gold divider with a diamond stud */}
            <div className="cert-divider relative z-10 mx-auto mt-3 flex w-[70%] max-w-sm items-center" aria-hidden>
              <span className="h-px flex-1" style={{ backgroundColor: gold }} />
              <span className="mx-2 size-2 rotate-45" style={{ backgroundColor: gold }} />
              <span className="h-px flex-1" style={{ backgroundColor: gold }} />
            </div>

            {/* ── Completion assertion + program title ── */}
            <p className="cert-statement relative z-10 mt-4 text-center text-[15px] text-slate-600">
              {CERT_ASSERT_AR}
            </p>
            <p className="cert-program relative z-10 mt-1 text-center text-[1.35rem] font-extrabold leading-8" style={{ color: brand }}>
              {view.contentSubtitle ? <span>{view.contentSubtitle} </span> : null}
              {view.contentTitle ? (
                <>«{view.contentTitle}»</>
              ) : !view.contentSubtitle ? (
                <span className="text-slate-400">—</span>
              ) : null}
            </p>

            {/* ── Information strip: completion date · training hours · training venue ── */}
            <div
              className="cert-info-grid relative z-10 mx-auto mt-5 grid max-w-3xl grid-cols-1 overflow-hidden rounded-xl border sm:grid-cols-3 sm:divide-x sm:divide-x-reverse"
              style={{ borderColor: "#E2E8F0", backgroundColor: "#F8FAFC" }}
            >
              <div className="px-4 py-3 text-center">
                <p className="text-[10px] font-bold" style={{ color: gold }}>
                  تاريخ الإتمام
                </p>
                <p className="cert-info-value mt-0.5 text-[15px] font-extrabold" style={{ color: CERT_INK }}>
                  {formatIssueDate(view.issuedAt)}
                </p>
              </div>
              <div
                className="border-t px-4 py-3 text-center sm:border-t-0"
                style={{ borderColor: "#E2E8F0" }}
              >
                <p className="text-[10px] font-bold" style={{ color: gold }}>
                  عدد الساعات التدريبية
                </p>
                <p className="cert-info-value mt-0.5 text-[15px] font-extrabold" style={{ color: CERT_INK }}>
                  {formatHoursAr(view.trainingHours)}
                </p>
              </div>
              <div
                className="border-t px-4 py-3 text-center sm:border-t-0"
                style={{ borderColor: "#E2E8F0" }}
              >
                <p className="text-[10px] font-bold" style={{ color: gold }}>
                  حصة التدريب
                </p>
                <p className="cert-info-value mt-0.5 text-[15px] font-extrabold" style={{ color: CERT_INK }}>
                  {CERT_TRAINING_VENUE_AR}
                </p>
              </div>
            </div>

            {/* ── Bottom row: manager (right) · QR verification (center) · supervisor (left) ── */}
            <div
              className="cert-bottom relative z-10 mt-5 grid grid-cols-1 items-center gap-x-4 gap-y-4 border-t pt-4 sm:grid-cols-[1fr_auto_1fr]"
              style={{ borderColor: "#E2E8F0" }}
            >
              <div className="flex justify-center">
                <SignatureColumn
                  roleLabel={view.schoolSignatoryTitle ?? "مدير المدرسة"}
                  name={view.schoolSignatoryName}
                  hint="التوقيع والاعتماد"
                  brand={brand}
                />
              </div>

              <div className="cert-verify flex flex-col items-center text-center">
                <div className="cert-qr-frame rounded-lg border border-slate-200 bg-white p-1.5">
                  {qrDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qrDataUrl}
                      alt="رمز الاستجابة السريعة للتحقق من الشهادة"
                      className="cert-qr size-[84px]"
                    />
                  ) : (
                    <div className="flex size-[84px] items-center justify-center text-[9px] text-slate-400">
                      {verifyUrl}
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] font-extrabold" style={{ color: CERT_INK }}>
                  تحقق من صحة الشهادة
                </p>
                <p dir="ltr" className="text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                  Scan to Verify
                </p>
              </div>

              <div className="flex justify-center">
                <SignatureColumn
                  roleLabel="المشرف التربوي"
                  name={view.supervisorName}
                  hint="التوقيع"
                  brand={brand}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}