import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Hourglass, ShieldCheck } from "lucide-react";

import { logoutAction } from "@/app/actions/auth";
import { AppShell } from "@/components/layout/app-shell";
import { AuthCard } from "@/components/auth/auth-card";
import { navIdsForRole } from "@/lib/auth/roles";
import { getCurrentUser, getPendingTeacherSession } from "@/lib/auth/session";
import { resolvePublicBranding, resolveViewerBranding } from "@/lib/branding";

export const metadata: Metadata = {
  title: "حسابك قيد التفعيل",
};

/** First letters of the first two name words — matches the shell
 * identity chip convention ("محمد علي" -> "م.ع"). */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  const initials = parts.map((w) => w.charAt(0)).join(".");
  return initials.length > 0 ? initials : "؟";
}

/**
 * DEDICATED PENDING ACTIVATION screen — the single landing surface of a
 * PENDING teacher account (post-registration and post-login), and the
 * screen every protected page redirects to via requireUser().
 *
 * The page is strictly three-state, resolved server-side on EVERY
 * request:
 *
 *  1. ACTIVE session (any role)               -> redirect("/")
 *     A signed-in user — e.g. the school manager who generated the
 *     registration link — can NEVER see this screen wrapped inside
 *     their own shell: that was the reported vulnerability (the pending
 *     screen rendering inside the School Manager layout+sidebar).
 *
 *  2. PENDING teacher session                 -> in-shell teacher screen
 *     The app shell renders with the TEACHER sidebar (navIdsForRole
 *     computed for TEACHER on the server) — the dedicated Teacher
 *     interface exists even before activation. The content card says
 *     exactly one thing: the account is pending activation, wait until
 *     the school administration assigns an Educational Supervisor and
 *     completes the activation. No page content, no data, no actions
 *     (logout excepted). Clicking ANY sidebar entry bounces back here —
 *     requireUser() redirects a pending session to this page on every
 *     protected route (teacher pages, manager pages, anything else).
 *
 *  3. No session                              -> standalone gate card
 *     The anonymous variant (duplicate-suppression landing): shared
 *     AuthCard shell, echoes only the typed email address, never any
 *     account status beyond "pending".
 *
 * The pending session itself resolves ZERO data anywhere: getCurrentUser()
 * is active-only, so pages, server actions and API routes all treat a
 * pending account exactly like an anonymous visitor.
 */
export default async function PendingActivationPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; school?: string }>;
}) {
  const { email: rawEmail, school } = await searchParams;

  // 1. Any ACTIVE session leaves the gate immediately — the pending
  //    screen can never render inside an authenticated shell (School
  //    Manager layout included).
  const activeUser = await getCurrentUser();
  if (activeUser) {
    redirect("/");
  }

  // 2. PENDING self-registered teacher -> the dedicated Teacher
  //    interface (teacher sidebar visible) with the gate card inside.
  const pending = await getPendingTeacherSession();
  if (pending) {
    const resolved = await resolveViewerBranding({ schoolId: pending.schoolId });
    const wrapperStyle = resolved.cssVars as CSSProperties;

    return (
      <div style={wrapperStyle}>
        <AppShell
          user={{
            id: pending.id,
            name: pending.name,
            email: pending.email,
            role: pending.role,
            initials: initialsOf(pending.name),
          }}
          allowedModuleIds={navIdsForRole("TEACHER")}
          branding={resolved.branding}
        >
          <div className="mx-auto max-w-2xl">
            <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
              <div className="text-center">
                <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-brand-100 text-brand-700">
                  <Hourglass className="size-7" aria-hidden="true" />
                </span>
                <h1 className="mt-4 text-2xl font-bold tracking-tight">
                  حسابك قيد التفعيل
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  تم إنشاء حسابك بنجاح، ولكن حسابك لم يتم تفعيله بعد. لن
                  تتمكن من الوصول إلى أي صفحة أو محتوى — الدورات والدروس
                  والتقييمات والشهادات والإحصاءات والتقارير — حتى تُكمل
                  إدارة المدرسة تفعيل حسابك.
                </p>
              </div>

              <div className="mt-6 rounded-xl border border-brand-200/70 bg-brand-50/70 p-5">
                <p className="flex items-center gap-2 text-sm font-extrabold text-brand-800">
                  <ShieldCheck className="size-4.5 shrink-0" aria-hidden="true" />
                  ما الذي يحدث الآن؟
                </p>
                <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-brand-800/90">
                  <li className="flex gap-2">
                    <span aria-hidden="true">١.</span>
                    <span>
                      يُسندك منسق تقنية المعلومات في مدرستك إلى المشرف
                      التربوي الخاص بك.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span aria-hidden="true">٢.</span>
                    <span>
                      يتم تفعيل حسابك من إدارة المدرسة بعد إتمام الإسناد.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span aria-hidden="true">٣.</span>
                    <span>
                      بعد التفعيل يعمل حسابك مباشرة — لن تحتاج إلى إعادة
                      التسجيل أو إنشاء حساب جديد، وسوف تدخل ببيانات الدخول
                      نفسها التي أنشأتَها.
                    </span>
                  </li>
                </ol>
              </div>

              <p className="mt-5 text-center text-xs text-muted-foreground">
                حالة الحساب الحالية: <span className="font-bold">بانتظار التفعيل</span>
                {" — "}
                يرجى الانتظار حتى تقوم إدارة المدرسة بإسناد المشرف التربوي
                واستكمال التفعيل.
              </p>

              <form action={logoutAction} className="mt-5">
                <button
                  type="submit"
                  className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-center text-sm font-bold text-muted-foreground transition-colors hover:bg-muted"
                >
                  تسجيل الخروج
                </button>
              </form>
            </div>
          </div>
        </AppShell>
      </div>
    );
  }

  // 3. Anonymous visitor (duplicate-suppression landing, or a pending
  //    account whose cookie never existed): the standalone gate card.
  //    The school context (when the registration link carried one)
  //    keeps the same identity/colors the teacher registered under.
  const resolved = await resolvePublicBranding(school ?? null);
  const wrapperStyle = resolved.cssVars as CSSProperties;

  // Echo back ONLY the address the teacher just typed (bounded) —
  // never account status details beyond the pending message itself.
  const email = (rawEmail ?? "").trim().slice(0, 120);

  return (
    <div style={wrapperStyle}>
      <AuthCard
        branding={resolved.branding}
        className="max-w-md"
        compact
        title="حسابك قيد التفعيل"
        description="تم إنشاء حسابك بنجاح، ولكن حسابك لم يتم تفعيله بعد. يرجى الانتظار حتى تقوم إدارة المدرسة بإسناد المشرف التربوي إليك واستكمال تفعيل حسابك."
      >
        <div className="rounded-xl border border-brand-200/70 bg-brand-50/70 p-5 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-100 text-brand-700">
            <Hourglass className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-extrabold text-brand-800">
            الحالة: بانتظار التفعيل من إدارة المدرسة
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-brand-700/90">
            بعد إسنادك إلى المشرف التربوي وتفعيل حسابك سجّل الدخول بشكل
            طبيعي بالبريد وكلمة المرور الذين أنشأتَهما.
          </p>
          {email ? (
            <p className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-700">
              بريدك المسجّل:{" "}
              <span dir="ltr" className="truncate font-mono">
                {email}
              </span>
            </p>
          ) : null}
        </div>
        <Link
          href="/login"
          className="mt-4 block rounded-xl border border-brand-200 bg-white px-4 py-2.5 text-center text-sm font-bold text-brand-700 transition-colors hover:bg-brand-50"
        >
          العودة إلى شاشة تسجيل الدخول
        </Link>
      </AuthCard>
    </div>
  );
}