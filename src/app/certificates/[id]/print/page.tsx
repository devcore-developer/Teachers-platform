/**
 * Dedicated certificate PRINT page — /certificates/[id]/print.
 *
 * A bare, print-optimized route: no page chrome of its own, only the
 * certificate sheet + the auto-print trigger. The application shell
 * (sidebar/topbar/footer) is still mounted by the root layout for the
 * interactive view, but the scoped print stylesheet below removes it
 * from the print flow completely, so the browser prints EXACTLY ONE
 * A4-landscape page containing the sheet alone. The sheet component
 * (ManaraCertificate) owns its own print sizing rules; this page only
 * strips the shell.
 *
 * Authorization is identical to the detail page — getCertificateView
 * enforces ownership/scope server-side before anything renders.
 */
import Link from "next/link";
import { headers } from "next/headers";

import { getCurrentUser } from "@/lib/auth/session";
import { getCertificateView } from "@/lib/certificates/service";
import { qrDataUrl } from "@/lib/certificates/qr";
import { AccessDenied } from "@/app/assignments/ui";
import { ManaraCertificate } from "@/components/certificates/manara-certificate";
import { AutoPrint } from "./auto-print";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "طباعة الشهادة",
};

export default async function CertificatePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    return <AccessDenied hint="الجلسة منتهية — سجّل الدخول من جديد." />;
  }
  const { id } = await params;
  const result = await getCertificateView(user, id);
  if (!result.ok) return <AccessDenied hint={result.message} />;
  const view = result.data;

  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  const verifyUrl = `${proto}://${host}/verify?code=${view.verificationCode}`;
  const qr = await qrDataUrl(verifyUrl);

  return (
    <div id="certificate-print-page-root">
      <AutoPrint certificateNumber={view.certificateNumber} />

      <section id="certificate-print-section">
        <ManaraCertificate view={view} qrDataUrl={qr} verifyUrl={verifyUrl} />
      </section>

      <div className="no-print mt-6 text-center">
        <Link
          href={`/certificates/${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          العودة إلى صفحة الشهادة
        </Link>
      </div>

      <style>{`
        @media print {
          html, body { background: #FFFFFF !important; margin: 0 !important; }
          aside, header, nav, footer, .no-print { display: none !important; }
          main > div > *:not(#certificate-print-page-root) { display: none !important; }
          #certificate-print-page-root > *:not(#certificate-print-section) { display: none !important; }
          main, main > div, #certificate-print-page-root, #certificate-print-section {
            padding: 0 !important;
            margin: 0 !important;
            max-width: none !important;
            width: 100% !important;
          }
          /* shell wrappers may carry min-height:100vh — that alone
             re-creates a second page in print; collapse them. */
          body > div, body > div > div { min-height: 0 !important; height: auto !important; }
        }
        @page { size: A4 landscape; margin: 8mm; }
      `}</style>
    </div>
  );
}