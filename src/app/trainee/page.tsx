/**
 * Administrative trainee dashboard (/trainee) — the dedicated learner
 * surface for the متدرب إداري category. A clean, focused dashboard with
 * NO teacher data whatsoever: the available-courses count comes from the
 * SAME school-scoped catalog service the academy uses, "دوراتي" and
 * progress read the SAME enrollment/progress/completion services the
 * learning journey uses, and certificates read the owner's own rows.
 * No growth, no supervision, no assignments, no teacher analytics —
 * those stay behind their own role guards server-side.
 */
import Link from "next/link";

import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listPublishedCourses } from "@/lib/training/service";
import { getCourseLearningStatus } from "@/lib/training/progress";
import {
  AccessDenied,
  Card,
  EmptyState,
  PageHeader,
  StatTile,
} from "@/app/assignments/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "تدريبي | منارة",
};

export default async function TraineeDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const params = await searchParams;
  // First screen right after self-registration — the registration
  // action signs the fresh trainee in and lands here with ?welcome=1.
  const showWelcome = params.welcome === "1";
  const user = await getCurrentUser();
  if (!user) {
    return <AccessDenied hint="الجلسة منتهية — سجّل الدخول من جديد." />;
  }
  // Server-side role fence — trainees ONLY. Every other role is
  // rejected here regardless of navigation.
  if (user.role !== "TRAINEE") {
    return (
      <AccessDenied hint="لوحة المتدرب الإداري متاحة لحسابات المتدربين الإداريين فقط." />
    );
  }

  const viewer = { id: user.id, role: user.role, schoolId: user.schoolId };

  const [available, mine, completions, certificatesCount] = await Promise.all([
    listPublishedCourses(viewer, { page: 1 }),
    listPublishedCourses(viewer, { page: 1, mine: true }),
    db.courseCompletion.findMany({
      where: { userId: user.id },
      include: {
        course: { select: { titleAr: true } },
        certificate: { select: { id: true } },
      },
      orderBy: { completedAt: "desc" },
      take: 8,
    }),
    db.certificate.count({ where: { teacherId: user.id } }),
  ]);

  const availableRows = available.ok ? available.data.rows.slice(0, 4) : [];
  const availableTotal = available.ok ? available.data.total : 0;
  const mineRows = mine.ok ? mine.data.rows : [];
  const mineTotal = mine.ok ? mine.data.total : 0;

  // تقدمي التدريبي — bounded per-course progress for the newest
  // enrollments (school-scale data; never unbounded).
  const progressRows = await Promise.all(
    mineRows.slice(0, 6).map(async (course) => {
      const status = await getCourseLearningStatus(viewer, course.id);
      const completed = completions.some((row) => row.courseId === course.id);
      return {
        courseId: course.id,
        titleAr: course.titleAr,
        lessonsPercent: status.ok ? status.data.lessonsPercent : 0,
        completed,
      };
    })
  );

  return (
    <div>
      <PageHeader
        title="تدريبي"
        subtitle="لوحة المتدرب الإداري — دورات مدرستك المتاحة وتقدمك واختباراتك وشهاداتك في مكان واحد."
        actions={
          <Link
            href="/academy"
            className="rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0d5f59]"
          >
            استعرض الأكاديمية
          </Link>
        }
      />

      {/* ── Onboarding welcome — the FIRST screen after registration ── */}
      {showWelcome ? (
        <div className="mb-6 overflow-hidden rounded-2xl border border-teal-200 bg-white shadow-sm">
          <div className="bg-[#11433B] px-5 py-4">
            <p className="text-base font-extrabold text-white">
              مرحبًا بك في مساحة تدريبك
            </p>
            <p className="mt-1 text-xs leading-relaxed text-teal-100">
              تم إنشاء حسابك بنجاح — أنت متدرب إداري مرتبط بمدرستك مباشرة،
              وكل دورات مدرستك المنشورة متاحة لك هنا مع تقدمك واختباراتك
              وشهاداتك.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-3">
            <li className="rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3">
              <p className="text-xs font-extrabold text-[#0F766E]">
                1 — استعرض واختر
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                من الأكاديمية التدريبية استعرض دورات مدرستك المتاحة وسجّل في
                الدورة التي تناسبك.
              </p>
            </li>
            <li className="rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3">
              <p className="text-xs font-extrabold text-[#0F766E]">
                2 — تعلّم وتتبّع
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                افتح الدروس وشاهد المحتوى، ويتتبع هذا القسم تقدمك درسًا درسًا
                تلقائيًا.
              </p>
            </li>
            <li className="rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3">
              <p className="text-xs font-extrabold text-[#0F766E]">
                3 — أكمل واحصل على شهادتك
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                عند إتمام متطلبات الدورة تُصدر شهادة المتدرب الإداري باسمك
                تلقائيًا وتظهر في «شهاداتي».
              </p>
            </li>
          </ul>
        </div>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="الدورات المتاحة" value={availableTotal} tone="brand" />
        <StatTile label="دوراتي" value={mineTotal} tone="brand" />
        <StatTile label="الدورات المكتملة" value={completions.length} tone="success" />
        <StatTile label="شهاداتي" value={certificatesCount} tone="success" />
      </div>

      {/* ── تقدمي التدريبي ── */}
      <div className="mb-6">
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-800">تقدمي التدريبي</h2>
          <Link href="/academy?mine=1" className="text-xs font-bold text-[#0F766E] hover:underline">
            كل دوراتي
          </Link>
        </div>
        {progressRows.length === 0 ? (
          <EmptyState
            title="لم تسجل في دورة بعد"
            hint="استعرض الدورات المتاحة لمدرستك في الأكاديمية التدريبية وسجل في الدورة التي تناسبك."
          />
        ) : (
          <ul className="space-y-3">
            {progressRows.map((row) => (
              <li
                key={row.courseId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-800">
                    {row.titleAr}
                  </p>
                  <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${row.lessonsPercent}%`,
                        backgroundColor: row.completed ? "#059669" : "#0F766E",
                      }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${
                      row.completed
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-teal-50 text-teal-700"
                    }`}
                  >
                    {row.completed
                      ? "مكتملة"
                      : `تقدم المحتوى ${row.lessonsPercent}%`}
                  </span>
                  <Link
                    href={`/academy/learn/${row.courseId}`}
                    className="rounded-lg border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50"
                  >
                    متابعة التعلم
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>

      {/* ── الدورات المكتملة ── */}
      <div className="mb-6">
      <Card>
        <h2 className="mb-3 text-sm font-extrabold text-slate-800">
          الدورات المكتملة
        </h2>
        {completions.length === 0 ? (
          <EmptyState
            title="لا توجد دورات مكتملة بعد"
            hint="عند إتمام متطلبات الدورة (الدروس والاختبار) سيظهر الإتمام هنا وتُصدر شهادتك تلقائيًا."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {completions.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-800">
                    {row.course.titleAr}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    أُكملت في{" "}
                    {row.completedAt.toLocaleDateString("ar-EG", {
                      dateStyle: "medium",
                    })}
                    {row.hours ? ` — ${row.hours} ساعة تدريبية` : ""}
                  </p>
                </div>
                {row.certificate ? (
                  <Link
                    href={`/certificates/${row.certificate.id}`}
                    className="rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0d5f59]"
                  >
                    عرض الشهادة
                  </Link>
                ) : (
                  <span className="text-xs font-semibold text-amber-700">
                    بانتظار اكتمال بيانات اعتماد الشهادة
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>

      {/* ── الدورات المتاحة ── */}
      <div className="mb-6">
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="mb-3 text-sm font-extrabold text-slate-800">
            الدورات المتاحة لمدرستك
          </h2>
          <Link href="/academy" className="text-xs font-bold text-[#0F766E] hover:underline">
            الأكاديمية التدريبية
          </Link>
        </div>
        {availableRows.length === 0 ? (
          <EmptyState
            title="لا توجد دورات منشورة متاحة حاليًا"
            hint="ستظهر هنا دورات مدرستك المنشورة فور توافرها."
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {availableRows.map((course) => (
              <li
                key={course.id}
                className="rounded-lg border border-slate-100 px-4 py-3"
              >
                <Link
                  href={`/academy/courses/${course.id}`}
                  className="text-sm font-bold text-slate-800 hover:text-[#0F766E] hover:underline"
                >
                  {course.titleAr}
                </Link>
                <p className="mt-1 text-[11px] text-slate-500">
                  {course.lessonsCount} درسًا
                  {course.estimatedHours ? ` · ${course.estimatedHours} ساعة` : ""}
                  {course.enrolled ? " · مسجَّل فيها" : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>

      {/* ── Quick links: الاختبارات · شهاداتي ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Link
          href="/assessments"
          className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-teal-300 hover:shadow-sm"
        >
          <p className="text-sm font-extrabold text-slate-800">الاختبارات</p>
          <p className="mt-1 text-xs text-slate-500">
            اختبارات دوراتك المسجَّلة — النتائج والمحاولات المتاحة.
          </p>
        </Link>
        <Link
          href="/my-certificates"
          className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-teal-300 hover:shadow-sm"
        >
          <p className="text-sm font-extrabold text-slate-800">شهاداتي</p>
          <p className="mt-1 text-xs text-slate-500">
            شهادات المتدرب الإداري الصادرة لك — عرض وطباعة وحفظ PDF.
          </p>
        </Link>
      </div>
    </div>
  );
}