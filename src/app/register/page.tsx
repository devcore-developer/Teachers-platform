import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Link2Off } from "lucide-react";

import { AuthCard } from "@/components/auth/auth-card";
import { clientClassFromUserAgent } from "@/lib/auth/public-routes";
import { hashToken } from "@/lib/auth/one-time-tokens";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { cookies, headers } from "next/headers";

export const metadata = {
  title: "رابط التسجيل غير مكتمل | منارة",
};

export const dynamic = "force-dynamic";

/**
 * Bare /register entry — catches links that lost their token segment
 * in the sharing chain (line-wrapped WhatsApp messages, truncated
 * copies, in-app browsers that strip the path). Before this page
 * existed such a request hit Next's bare 404 — and on deployments
 * where the URL was cut back to the DOMAIN root, the visitor landed
 * on "/" and the dashboard guard redirected them to /login, which
 * teachers reported as "the registration link opens the login page".
 *
 * Behavior:
 *   • /register?token=<raw>  — canonical redirect to the dynamic
 *     route /register/<token> (same-app public→public redirect that
 *     PRESERVES the token; the token page resolves/validates as usual).
 *   • /register (no token)   — the friendly incomplete-link screen:
 *     clear Arabic guidance to re-open the FULL link exactly as
 *     received from the school administration, plus the login path.
 *
 * This page NEVER redirects to /login for missing auth, and every
 * visit logs one [register-access] diagnostic line (token fingerprint
 * only, session presence as a boolean) so truncated-link traffic is
 * measurable in production.
 */
export default async function RegisterEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token: queryToken } = await searchParams;
  const candidate = (queryToken ?? "").trim();

  const hasSession = Boolean((await cookies()).get(SESSION_COOKIE)?.value);
  const clientClass = clientClassFromUserAgent(
    (await headers()).get("user-agent")
  );

  if (candidate) {
    console.info(
      `[register-access] bare-register redirect-to-canonical ` +
        `fingerprint=${hashToken(candidate).slice(0, 12)} ` +
        `hasSession=${hasSession} client=${clientClass}`
    );
    redirect(`/register/${encodeURIComponent(candidate)}`);
  }

  console.info(
    `[register-access] bare-register incomplete-link screen ` +
      `hasSession=${hasSession} client=${clientClass}`
  );

  return (
    <AuthCard
      compact
      title="رابط التسجيل غير مكتمل"
      description="التسجيل الذاتي للمعلمين يجري حصريًا عبر الروابط المخصصة التي تولّدها إدارة المدرسة."
    >
      <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-5 text-center">
        <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <Link2Off className="size-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-extrabold text-amber-800">
          الرابط الذي فتحته لا يحتوي على مفتاح التسجيل
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-amber-700">
          لكل مدرسة رابط تسجيل خاص على الصيغة
          <span dir="ltr" className="mx-1 font-bold">
            /register/&lt;مفتاح&gt;
          </span>
          — افتح الرابط كاملًا كما وصلك من إدارة مدرستك دون حذف أو تعديل أي
          جزء منه. لو وصلك الرابط داخل رسالة مقطوعة الأسطر، انسخه كاملًا والصقه
          في شريط عنوان المتصفح مباشرة.
        </p>
      </div>
      <Link
        href="/login"
        className="mt-4 block rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-center text-sm font-bold text-brand-700 transition-colors hover:bg-brand-100"
      >
        لديك حساب بالفعل؟ سجّل الدخول
      </Link>
    </AuthCard>
  );
}