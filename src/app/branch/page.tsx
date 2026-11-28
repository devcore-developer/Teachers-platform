import { Award, BookOpen, Clock, GraduationCap, UserCheck, Users } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/platform/status-badge";
import { EmptyState } from "@/components/platform/empty-state";
import { SectionCard } from "@/components/platform/section-card";
import { requireBranchManagerContext } from "@/lib/auth/dev-admin";
import {
  getBranchDashboardStats,
  getBranchForManager,
  getBranchUsers,
} from "@/lib/branches/service";

export const metadata = {
  title: "لوحة الفرع | منارة",
};

export const dynamic = "force-dynamic";

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Users;
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-xl border bg-background/60 p-4">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-brand-600" aria-hidden="true" />
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
      </div>
      <p className="mt-1.5 text-2xl font-black tabular-nums">{value}</p>
    </div>
  );
}

/**
 * BRANCH_MANAGER dashboard — the branch manager's home. Everything is
 * derived from the manager's OWN branch (User.branchId resolved on the
 * server); a manager without a branch binding never reaches this page
 * (requireBranchManagerContext redirects to /forbidden).
 */
export default async function BranchDashboardPage() {
  const ctx = await requireBranchManagerContext();
  const [branch, stats, users] = await Promise.all([
    getBranchForManager(ctx),
    getBranchDashboardStats(ctx),
    getBranchUsers(ctx),
  ]);

  // Defense in depth — a stale/tampered branch binding surfaces as 404.
  if (!branch) {
    return (
      <div>
        <PageHeader
          title="لوحة الفرع"
          description="لم يتم العثور على فرعك المرتبط — تواصل مع مدير مدرستك."
          breadcrumbs={[{ label: "الرئيسية" }, { label: "لوحة الفرع" }]}
        />
        <EmptyState
          icon={Users}
          title="لا يوجد فرع مرتبط بحسابك"
          description="حساب مدير الفرع يجب أن يكون مرتبطًا بفرع واحد — اطلب من مدير مدرستك إسنادك إلى فرعك."
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={`لوحة فرع ${branch.nameAr}`}
        description={`مؤشرات وبيانات فرعك داخل ${branch.schoolName} — نطاق فرعك فقط، بيانات الفروع الأخرى غير متاحة لهذه الصفحة.`}
        breadcrumbs={[{ label: "الرئيسية" }, { label: "لوحة الفرع" }]}
        meta={
          branch.isActive ? (
            <StatusBadge tone="success">فرع نشط</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">فرع موقوف</StatusBadge>
          )
        }
      />

      {/* Branch identity + classifications (persisted multi-select values) */}
      <SectionCard
        title="بطاقة الفرع"
        description="التصنيفات المحفوظة لهذا الفرع — تُدار من مدير المدرسة في إدارة الفروع."
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">المدرسة</dt>
            <dd className="mt-1 text-sm font-bold">{branch.schoolName}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">مدير الفرع</dt>
            <dd className="mt-1 text-sm font-bold">
              {branch.managerName ?? (
                <span className="font-semibold text-muted-foreground">
                  لم يُسند بعد — تُديره إدارة المدرسة
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">المراحل التعليمية</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {branch.stageLabels.length > 0 ? (
                branch.stageLabels.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700"
                  >
                    {label}
                  </span>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">التصنيف</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {branch.genderLabels.length > 0 ? (
                branch.genderLabels.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700"
                  >
                    {label}
                  </span>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">—</span>
              )}
            </dd>
          </div>
        </dl>
      </SectionCard>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat icon={Users} label="معلمو الفرع" value={stats.teachersTotal} />
        <Stat icon={UserCheck} label="معلمون نشطون" value={stats.teachersActive} />
        <Stat icon={GraduationCap} label="مشرفون على الفرع" value={stats.supervisorsCount} />
        <Stat icon={Clock} label="إجمالي الساعات التدريبية" value={stats.trainingHours} />
        <Stat icon={BookOpen} label="دورات مكتملة" value={stats.courseCompletions} />
        <Stat icon={Award} label="شهادات صادرة لمعلمي الفرع" value={stats.certificatesIssued} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="معلمو الفرع"
          description="قائمة حقيقية من قاعدة البيانات — معلمو فرعك فقط."
        >
          {users.teachers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="لا يوجد معلمون مرتبطون بالفرع بعد"
              description="يُسند المعلمون إلى الفرع من منسق تقنية المعلومات في مدرستك."
            />
          ) : (
            <ul className="divide-y rounded-xl border" role="list">
              {users.teachers.map((teacher) => (
                <li key={teacher.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{teacher.name}</p>
                    <p className="truncate text-xs text-muted-foreground" dir="ltr">
                      {teacher.email}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    <span className="text-muted-foreground">
                      {teacher.supervisor
                        ? `المشرف: ${teacher.supervisor.name}`
                        : "بانتظار إسناد المشرف"}
                    </span>
                    {teacher.isActive ? (
                      <StatusBadge tone="success" withDot={false}>
                        نشط
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral" withDot={false}>
                        موقوف
                      </StatusBadge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="المشرفون التربويون على الفرع"
          description="المشرفون الممنوحون تغطية هذا الفرع في تنظيم المدرسة."
        >
          {users.supervisors.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="لا يوجد مشرفون ممنوحون لهذا الفرع"
              description="تُدار نطاقات المشرفين من إدارة المدرسة في صفحة المستخدمين."
            />
          ) : (
            <ul className="divide-y rounded-xl border" role="list">
              {users.supervisors.map((supervisor) => (
                <li key={supervisor.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{supervisor.name}</p>
                    <p className="truncate text-xs text-muted-foreground" dir="ltr">
                      {supervisor.email}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {supervisor.assignedTeachers} معلم مُسند
                    </span>
                    {supervisor.isActive ? (
                      <StatusBadge tone="success" withDot={false}>
                        نشط
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral" withDot={false}>
                        موقوف
                      </StatusBadge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}