 import Link from "next/link";
import {
  ClipboardCheck,
  Eye,
  GraduationCap,
  MonitorPlay,
  Pencil,
  Plus,
  Search,
  TrendingUp,
  Users,
  X,
} from "lucide-react";

import {
  EmptyHint,
  Pill,
  formatDate,
  statusLabel,
  statusTone,
} from "@/app/supervision/supervisor-ui";
import { DeleteTrainingButton } from "@/app/supervision/training/unified/delete-training-dialog";
import { TRAINING_DOMAINS } from "@/config/training-domains";
import {
  listSupervisorAcademyTrainings,
  type SupervisorAcademyTrainingRow,
  type TrainingStaffContext,
} from "@/lib/supervision/training";

/* ------------------------------------------------------------------ */
/* Training Management — the school-wide supervisor-training listing    */
/* (rendered on /supervision/training).                                 */
/*                                                                      */
/* ONE listing for THREE roles, stamped with the REAL creator of every  */
/* course (Course.createdBy — DB-resolved, never a client claim):       */
/*   • the owner supervisor gets Open/Manage · Edit · Delete on their   */
/*     OWN courses;                                                     */
/*   • every OTHER supervisor's course is VIEW-ONLY for them — the      */
/*     card carries a plain «اطلاع» link and NO enabled editing         */
/*     controls (the server re-verifies ownership on every mutation     */
/*     anyway — the UI never lies);                                     */
/*   • SCHOOL_MANAGER (المدير العام) + DEVELOPMENT_OFFICE_MANAGER get   */
/*     the full management set on EVERY row of their school.            */
/*                                                                      */
/* ONE data path only: the same tenant-fenced supervision service       */
/* (listSupervisorAcademyTrainings). The URL-driven search/filters      */
/* narrow THAT list for display — no second query, no second dataset.  */
/*                                                                      */
/* Delete NEVER deletes directly — it opens the SAME secure             */
/* confirmation dialog, whose default redirectTo keeps the actor HERE   */
/* on /supervision/training after the deletion commits.                 */
/* ------------------------------------------------------------------ */

/** Same field styling as the shared catalog filters (blue brand). */
const selectClass =
  "h-9 w-full appearance-none rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const inputClass =
  "h-9 w-full rounded-lg border border-input bg-background px-3 pe-8 text-sm shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export async function SupervisorTrainingManageListing({
  ctx,
  q = "",
  category = "",
}: {
  /** Session-resolved training-staff context (requireTrainingStaffContext). */
  ctx: TrainingStaffContext;
  q?: string;
  category?: string;
}) {
  const allTrainings = await listSupervisorAcademyTrainings(ctx);

  /* URL-driven narrowing of the ONE listing (display-level filter on
   * an already school-fenced, ownership-scoped read). */
  const qTrim = q.trim();
  const categoryTrim = category.trim();
  const trainings = allTrainings.filter((training) => {
    const matchesQ = qTrim.length === 0 || training.titleAr.includes(qTrim);
    const matchesCategory =
      categoryTrim.length === 0 || training.category === categoryTrim;
    return matchesQ && matchesCategory;
  });
  const isFiltered = qTrim.length > 0 || categoryTrim.length > 0;

  return (
    <section
      aria-labelledby="my-trainings-heading"
      className="rounded-xl border-2 border-brand-600/30 bg-brand-600/[0.04]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-600/20 px-4 py-3">
        <div className="min-w-0">
          <h2
            id="my-trainings-heading"
            className="flex flex-wrap items-center gap-2 text-sm font-black text-foreground"
          >
            <MonitorPlay className="size-4 text-brand-600" aria-hidden="true" />
            تدريبات المشرفين — مدرستك
            <span className="rounded-full bg-brand-600/10 px-2 py-0.5 text-[10px] font-bold text-brand-600">
              {trainings.length}
            </span>
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {ctx.role === "EDUCATIONAL_SUPERVISOR"
              ? "تدريباتك قابلة للتعديل والحذف — تدريبات زملائك تظهر للاطلاع فقط."
              : "صلاحية إدارة كاملة على كل تدريبات المشرفين في مدرستك — مع اسم منشئ كل تدريب."}
          </p>
        </div>
        {ctx.role === "EDUCATIONAL_SUPERVISOR" && (
          <Link
            href="/supervision/training/new"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-700"
          >
            <Plus className="size-4" aria-hidden="true" />
            إنشاء تدريب جديد
          </Link>
        )}
      </div>

      {/* Search + filters — URL-driven GET form, same pattern as the
          catalog filters (works without client JS, stateless). The
          category options are the supervisor training domains actually
          stored in Course.category for trainings created here. */}
      <form
        action="/supervision/training"
        method="get"
        className="flex flex-wrap items-end gap-2 border-b border-brand-600/20 px-4 py-3"
      >
        <label className="min-w-0 flex-1 basis-56 space-y-1">
          <span className="block text-[11px] font-bold text-muted-foreground">
            بحث بالعنوان
          </span>
          <div className="relative">
            <Search
              className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="اكتب عنوان التدريب…"
              className={inputClass}
            />
          </div>
        </label>
        <label className="w-full max-w-60 space-y-1">
          <span className="block text-[11px] font-bold text-muted-foreground">
            المجال التدريبي
          </span>
          <select name="category" defaultValue={category} className={selectClass}>
            <option value="">كل المجالات</option>
            {TRAINING_DOMAINS.map((domain) => (
              <option key={domain} value={domain}>
                {domain}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-bold text-white transition-colors hover:bg-brand-700"
        >
          <Search className="size-3.5" aria-hidden="true" />
          تطبيق
        </button>
        {isFiltered && (
          <a
            href="/supervision/training"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-accent"
          >
            <X className="size-3.5" aria-hidden="true" />
            مسح
          </a>
        )}
      </form>

      <div className="p-4">
        {trainings.length === 0 ? (
          isFiltered ? (
            <EmptyHint
              title="لا توجد تدريبات مطابقة للبحث"
              description="جرّب تعديل كلمة البحث أو المجال التدريبي — أو اضغط «مسح» لعرض كل تدريباتك."
            />
          ) : (
            <EmptyHint
              title={
                ctx.role === "EDUCATIONAL_SUPERVISOR"
                  ? "لم تنشئ تدريبات بعد"
                  : "لا توجد تدريبات منشأة من المشرفين بعد"
              }
              description={
                ctx.role === "EDUCATIONAL_SUPERVISOR"
                  ? "اضغط «إنشاء تدريب جديد» — الصفحة تفتح فورًا بكل أقسامها جاهزة للتعديل، ويبقى تدريبك مسودة حتى تنشره."
                  : "تظهر هنا كل تدريبات المشرفين التربويين في مدرستك فور إنشائها — بخاصية الإدارة الكاملة لكل تدريب."
              }
            />
          )
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {trainings.map((training) => (
              <TrainingCard key={training.id} training={training} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function TrainingCard({ training }: { training: SupervisorAcademyTrainingRow }) {
  return (
    <li className="rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-foreground">
            {training.titleAr}
          </p>
          {/* Creator attribution — the REAL creator from the DB, on every
              card, for audit and accountability. */}
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>
              بواسطة{" "}
              <span className="font-bold text-foreground">
                {training.creatorName}
              </span>
            </span>
            {training.isOwn && (
              <span className="rounded-full bg-brand-600/10 px-2 py-0.5 text-[10px] font-bold text-brand-600">
                تدريبك
              </span>
            )}
            <span>· آخر تحديث {formatDate(new Date(training.updatedAt))}</span>
            {training.estimatedHours
              ? ` · ${training.estimatedHours} ساعات`
              : ""}
          </p>
        </div>
        <Pill tone={statusTone(training.status)}>
          {statusLabel(training.status)}
        </Pill>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="rounded-full bg-muted px-2 py-0.5">
          {training.sectionsCount} أقسام
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5">
          {training.lessonsCount} عناصر محتوى
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
          <Users className="size-3" aria-hidden="true" />
          {training.enrollmentsCount} معلم
        </span>
        {training.hasAssessment && (
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-600/10 px-2 py-0.5 font-bold text-brand-600">
            <ClipboardCheck className="size-3" aria-hidden="true" />
            اختبار
          </span>
        )}
        {training.hasSurvey && (
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-600/10 px-2 py-0.5 font-bold text-brand-600">
            <TrendingUp className="size-3" aria-hidden="true" />
            قياس أثر
          </span>
        )}
      </div>

      {/* Ownership-aware actions — the UI matches the SERVER rule exactly
          (canManageCourse): owner supervisor or school manager gets the
          full management set; anyone else gets a read-only view link with
          NO misleading enabled editing controls. */}
      {training.canManage ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link
            href={`/supervision/training/${training.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-brand-700"
          >
            <GraduationCap className="size-3.5" aria-hidden="true" />
            فتح مساحة إدارة التدريب
          </Link>
          <Link
            href={`/supervision/training/${training.id}#training-info`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-600/40 bg-card px-3 py-1.5 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
            تحرير التدريب
          </Link>
          <DeleteTrainingButton
            courseId={training.id}
            courseTitle={training.titleAr}
            lessonsCount={training.lessonsCount}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link
            href={`/supervision/training/${training.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:bg-accent"
          >
            <Eye className="size-3.5" aria-hidden="true" />
            عرض التدريب (اطلاع فقط)
          </Link>
          <span className="text-[11px] text-muted-foreground">
            تعديل وحذف متاحان لمنشئ التدريب ومديري المدرسة فقط.
          </span>
        </div>
      )}
    </li>
  );
}