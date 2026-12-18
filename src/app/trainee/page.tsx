/**
 * Administrative trainee dashboard (/trainee) — the dedicated learner
 * surface for the متدرب إداري category. A clean, focused dashboard with
 * NO teacher data whatsoever: every section reads the SAME services the
 * mandatory journey enforces — the school-scoped catalog, the
 * enrollment/progress/assessment status, own completions/certificates
 * and the own impact-survey responses. No growth, no supervision, no
 * assignments, no teacher analytics — those stay behind their own role
 * guards server-side.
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

  // تقدمي التدريبي — bounded per-course journey snapshot for the newest
  // enrollments: lesson percent + the pending final assessments (the
  // exam stage of the mandatory journey, locked until all lessons done).
  const progressRows = await Promise.all(
    mineRows.slice(0, 6).map(async (course) => {
      const status = await getCourseLearningStatus(viewer, course.id);
      const completed = completions.some((row) => row.courseId === course.id);
      return {
        courseId: course.id,
        titleAr: course.titleAr,
        lessonsPercent: status.ok ? status.data.lessonsPercent : 0,
        assessmentsPending: status.ok
          ? status.data.assessments.filter((exam) => !exam.passed).length
          : 0,
        completed,
      };
    })
  );
  const pendingExamRows = progressRows.filter(
    (row) => !row.completed && row.assessmentsPending > 0
  );

  // قياس الأثر — per completed course: is there a published impact
  // survey, and has THIS trainee already responded? Two bounded queries
  // over the trainee's own rows only (no other learner's data involved).
  const completionCourseIds = completions.map((row) => row.courseId);
  const [impactSurveys, myImpactResponses] = completionCourseIds.length
    ? await Promise.all([
        db.survey.findMany({
          where: {
            courseId: { in: completionCourseIds },
            status: "PUBLISHED",
            OR: [{ stage: "AFTER_TRAINING" }, { stage: null }],
          },
          select: { id: true, courseId: true },
        }),
        db.surveyResponse.findMany({
          where: {
            respondentId: user.id,
            status: "SUBMITTED",
            survey: { courseId: { in: completionCourseIds } },
          },
          select: { surveyId: true, survey: { select: { courseId: true } } },
        }),
      ])
    : [[], []];
  const surveyIdByCourse = new Map(
    impactSurveys
      .filter((survey) => survey.courseId !== null)
      .map((survey) => [survey.courseId as string, survey.id])
  );
  const respondedSurveyIds = new Set(myImpactResponses.map((row) => row.surveyId));
  const impactByCourse = new Map<string, "submitted" | "available">();
  for (const row of completions) {
    const surveyId = surveyIdByCourse.get(row.courseId);
    if (!surveyId) continue;
    impactByCourse.set(
      row.courseId,
      respondedSurveyIds.has(surveyId) ? "submitted" : "available"
    );
  }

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
                1 — استعرض وسجّل
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                من الأكاديمية التدريبية استعرض دورات مدرستك المتاحة وسجّل في
                الدورة — التسجيل شرط لفتح محتواها.
              </p>
            </li>
            <li className="rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3">
              <p className="text-xs font-extrabold text-[#0F766E]">
                2 — تعلّم بالترتيب
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                تُفتح الدروس بالترتيب بعد إكمال ما قبلها، وإكمال درس الفيديو
                يُحتسب من مشاهدتك الفعلية على الخادم.
              </p>
            </li>
            <li className="rounded-xl border border-teal-100 bg-teal-50/50 px-4 py-3">
              <p className="text-xs font-extrabold text-[#0F766E]">
                3 — اجتز واحصد شهادتك
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                بعد إتمام الدروس يُفتح الاختبار النهائي، وعند الاجتياز تُصدر
                شهادتك تلقائيًا ويُفتح قياس الأثر.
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
                      : row.lessonsPercent >= 100
                        ? "الدروس مكتملة — الاختبار التالي"
                        : `تقدم المحتوى ${row.lessonsPercent}%`}
                  </span>
                  {row.assessmentsPending > 0 && !row.completed ? (
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-extrabold text-amber-700">
                      {row.assessmentsPending} اختبار متبقٍ
                    </span>
                  ) : null}
                  <Link
                    href={`/academy/learn/${row.courseId}`}
                    className="rounded-lg border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50"
                  >
                    {row.completed ? "مراجعة الدورة" : "متابعة التعلم"}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>

      {/* ── اختبارات بانتظارك (المرحلة الثانية من الرحلة) ── */}
      {pendingExamRows.length > 0 ? (
        <div className="mb-6">
        <Card>
          <h2 className="mb-3 text-sm font-extrabold text-slate-800">
            اختبارات نهائية بانتظارك
          </h2>
          <ul className="space-y-2">
            {pendingExamRows.map((row) => (
              <li
                key={row.courseId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-100 bg-amber-50/50 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-800">
                    {row.titleAr}
                  </p>
                  <p className="mt-0.5 text-[11px] text-amber-700">
                    {row.lessonsPercent >= 100
                      ? "أكملت جميع الدروس — الاختبار متاح الآن"
                      : `يُفتح الاختبار بعد إكمال جميع الدروس — تقدمك ${row.lessonsPercent}%`}
                  </p>
                </div>
                <Link
                  href={`/academy/learn/${row.courseId}`}
                  className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                >
                  {row.lessonsPercent >= 100 ? "ابدأ الاختبار" : "أكمل الدروس"}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        </div>
      ) : null}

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
            {completions.map((row) => {
              const impact = impactByCourse.get(row.courseId);
              return (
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
                    {impact ? (
                      impact === "submitted" ? (
                        <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                          قياس الأثر: تم الإرسال
                        </span>
                      ) : (
                        <Link
                          href={`/academy/learn/${row.courseId}#impact`}
                          className="mt-1 inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-[10px] font-extrabold text-teal-700 hover:bg-teal-100"
                        >
                          قياس الأثر متاح — شارك الآن
                        </Link>
                      )
                    ) : null}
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
              );
            })}
          </ul>
        )}
      </Card>
      </div>

      {/* ── متاحة للتسجيل ── */}
      <div className="mb-6">
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-800">
            متاحة للتسجيل
          </h2>
          <Link href="/academy" className="text-xs font-bold text-[#0F766E] hover:underline">
            الأكاديمية التدريبية
          </Link>
        </div>
        {availableRows.filter((course) => !course.enrolled).length === 0 ? (
          <EmptyState
            title="لا توجد دورات جديدة للتسجيل حاليًا"
            hint="أنت مسجل في كل الدورات المتاحة لمدرستك — ستظهر الدورات المنشورة الجديدة هنا."
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {availableRows
              .filter((course) => !course.enrolled)
              .map((course) => (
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