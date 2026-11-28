import { GraduationCap, Users } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/platform/status-badge";
import { EmptyState } from "@/components/platform/empty-state";
import { SectionCard } from "@/components/platform/section-card";
import { requireBranchManagerContext } from "@/lib/auth/dev-admin";
import { getBranchForManager, getBranchUsers } from "@/lib/branches/service";

export const metadata = {
  title: "مستخدمو الفرع | منارة",
};

export const dynamic = "force-dynamic";

/**
 * BRANCH_MANAGER users page — the branch's teachers and educational
 * supervisors. Read-only monitoring: account creation/management stays
 * with the school administration (the service layer never accepts a
 * branch-manager actor for mutations). School AND branch scope are
 * forced server-side from the manager's session.
 */
export default async function BranchUsersPage() {
  const ctx = await requireBranchManagerContext();
  const [branch, users] = await Promise.all([
    getBranchForManager(ctx),
    getBranchUsers(ctx),
  ]);

  return (
    <div>
      <PageHeader
        title={branch ? `مستخدمو فرع ${branch.nameAr}` : "مستخدمو الفرع"}
        description="معلمو فرعك ومشرفوه التربويون — عرض ومتابعة فقط؛ إنشاء الحسابات وإدارتها من صلاحيات مدير المدرسة."
        breadcrumbs={[{ label: "الرئيسية" }, { label: "مستخدمو الفرع" }]}
      />

      <div className="space-y-6">
        <SectionCard
          title={`المعلمون (${users.teachers.length})`}
          description="كل معلم مرتبط بهذا الفرع مع مشرفه التربوي الحالي إن وُجد."
        >
          {users.teachers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="لا يوجد معلمون في هذا الفرع"
              description="يُسند المعلمون الجدد إلى الفروع من منسق تقنية المعلومات بعد تسجيلهم برابط المدرسة."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 text-start font-semibold">المعلم</th>
                    <th className="py-2 text-start font-semibold">البريد الإلكتروني</th>
                    <th className="py-2 text-start font-semibold">المشرف التربوي</th>
                    <th className="py-2 text-start font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {users.teachers.map((teacher) => (
                    <tr key={teacher.id} className="border-b last:border-b-0">
                      <td className="py-2.5 font-semibold">{teacher.name}</td>
                      <td className="py-2.5 text-muted-foreground" dir="ltr">
                        {teacher.email}
                      </td>
                      <td className="py-2.5">
                        {teacher.supervisor ? (
                          teacher.supervisor.name
                        ) : (
                          <span className="text-xs font-semibold text-muted-foreground">
                            بانتظار الإسناد
                          </span>
                        )}
                      </td>
                      <td className="py-2.5">
                        {teacher.isActive ? (
                          <StatusBadge tone="success" withDot={false}>
                            نشط
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral" withDot={false}>
                            موقوف
                          </StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={`المشرفون التربويون (${users.supervisors.length})`}
          description="المشرفون الممنوحون تغطية هذا الفرع وعدد معلمي الفرع المُسندين لكل منهم."
        >
          {users.supervisors.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="لا يوجد مشرفون على هذا الفرع"
              description="تُدار نطاقات فروع المشرفين من إدارة المدرسة."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 text-start font-semibold">المشرف</th>
                    <th className="py-2 text-start font-semibold">البريد الإلكتروني</th>
                    <th className="py-2 text-start font-semibold">معلمو الفرع المُسندون</th>
                    <th className="py-2 text-start font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {users.supervisors.map((supervisor) => (
                    <tr key={supervisor.id} className="border-b last:border-b-0">
                      <td className="py-2.5 font-semibold">{supervisor.name}</td>
                      <td className="py-2.5 text-muted-foreground" dir="ltr">
                        {supervisor.email}
                      </td>
                      <td className="py-2.5 tabular-nums">{supervisor.assignedTeachers}</td>
                      <td className="py-2.5">
                        {supervisor.isActive ? (
                          <StatusBadge tone="success" withDot={false}>
                            نشط
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral" withDot={false}>
                            موقوف
                          </StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}