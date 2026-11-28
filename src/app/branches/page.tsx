import { redirect } from "next/navigation";
import { Building2, Landmark, MapPinned, UserRound, Users } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { SectionCard } from "@/components/platform/section-card";
import { StatusBadge } from "@/components/platform/status-badge";
import { EmptyState } from "@/components/platform/empty-state";
import { requireUser } from "@/lib/auth/session";
import {
  listBranchesOfSchool,
  listBranchManagersOfSchool,
} from "@/lib/schools/service";
import { AddBranchDialog } from "@/components/schools/add-branch-dialog";
import {
  branchGenderLabel,
  branchStageLabel,
} from "@/lib/validation/schools";

export const metadata = {
  title: "الفروع",
};

export const dynamic = "force-dynamic";

/** Shared failure panel for load errors. */
function BranchesError() {
  return (
    <div className="rounded-xl border bg-card shadow-xs">
      <EmptyState
        icon={Building2}
        title="تعذر تحميل الفروع"
        description="حدث خطأ أثناء الاتصال بقاعدة البيانات. تحقق من تشغيل قاعدة البيانات ثم أعد تحميل الصفحة."
      />
    </div>
  );
}

/**
 * "الفروع" — the SCHOOL_MANAGER's replacement for the platform-wide
 * schools directory: the register of the branches of the manager's
 * OWN school, plus an "إضافة فرع جديد" header action that opens a
 * dialog and persists through the SAME createBranch server action the
 * platform admin uses (validation + tenant fence re-run on the server
 * for every submit — the manager can never reach another school).
 * Server-checked twice:
 *   1. the role guard below (navigation is never the boundary);
 *   2. the query itself is fenced to viewer.schoolId — which comes
 *      from the session, never from a client payload — so a manager
 *      can never see another school's branches, and any other role
 *      (including SUPER_ADMIN, who keeps the full /schools directory)
 *      is redirected away.
 */
export default async function BranchesPage() {
  const viewer = await requireUser();

  if (viewer.role !== "SCHOOL_MANAGER" || !viewer.schoolId) {
    redirect("/forbidden");
  }

  let branches: Awaited<ReturnType<typeof listBranchesOfSchool>> | null = null;
  try {
    branches = await listBranchesOfSchool(viewer.schoolId);
  } catch (error) {
    console.error("[branches] failed to load the school's branches", error);
  }

  if (!branches) {
    return (
      <div>
        <PageHeader
          title="الفروع"
          description="فروع مدرستك ومراحلها التعليمية ومديروها — نطاق مدرستك فقط."
          breadcrumbs={[{ label: "الفروع" }]}
        />
        <BranchesError />
      </div>
    );
  }

  // The branch-manager picklist for the add-branch dialog — the ACTIVE
  // BRANCH_MANAGER accounts of the manager's OWN school (session id, so
  // the list itself is school-scoped). A load failure degrades to an
  // empty picklist (the dialog then shows the "no manager accounts"
  // hint); the page itself still renders.
  let managers: Awaited<ReturnType<typeof listBranchManagersOfSchool>> = [];
  try {
    managers = await listBranchManagersOfSchool(viewer.schoolId);
  } catch (error) {
    console.error("[branches] failed to load branch-manager accounts", error);
  }

  const activeCount = branches.filter((branch) => branch.isActive).length;
  const teachersCount = branches.reduce(
    (sum, branch) => sum + branch.teachersCount,
    0
  );

  return (
    <div>
      <PageHeader
        title="الفروع"
        description="فروع مدرستك ومراحلها التعليمية ومديروها وعدد معلمي كل فرع — أضف فرعًا جديدًا مباشرة داخل نطاق مدرستك."
        breadcrumbs={[{ label: "الفروع" }]}
        actions={
          <AddBranchDialog schoolId={viewer.schoolId} managers={managers} />
        }
        meta={
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-border">
              <MapPinned className="size-3.5 text-brand-600" aria-hidden="true" />
              {branches.length} {branches.length === 1 ? "فرع" : "فروع"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-border">
              <Landmark className="size-3.5 text-brand-600" aria-hidden="true" />
              {activeCount} نشط من {branches.length}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-border">
              <Users className="size-3.5 text-brand-600" aria-hidden="true" />
              {teachersCount} {teachersCount === 1 ? "معلم" : "معلم"}
            </span>
          </>
        }
      />

      {branches.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-xs">
          <EmptyState
            icon={MapPinned}
            title="لا توجد فروع مسجلة لمدرستك بعد"
            description="أضف أول فرع لمدرستك وحدّد مراحله التعليمية وتصنيفه (بنين/بنات) ومديره، وستظهر بياناته كاملة هنا."
            action={
              <AddBranchDialog schoolId={viewer.schoolId} managers={managers} />
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {branches.map((branch) => (
            <SectionCard
              key={branch.id}
              title={branch.nameAr}
              description={branch.nameEn ?? undefined}
              action={
                branch.isActive ? (
                  <StatusBadge tone="success">نشط</StatusBadge>
                ) : (
                  <StatusBadge tone="neutral">موقوف</StatusBadge>
                )
              }
            >
              <div className="space-y-4 text-sm">
                <div className="flex flex-wrap gap-1.5">
                  {branch.stagesCsv
                    .split(",")
                    .filter(Boolean)
                    .map((stage) => (
                      <span
                        key={stage}
                        className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                      >
                        {branchStageLabel(stage)}
                      </span>
                    ))}
                  {branch.gendersCsv
                    .split(",")
                    .filter(Boolean)
                    .map((gender) => (
                      <span
                        key={gender}
                        className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                      >
                        {branchGenderLabel(gender)}
                      </span>
                    ))}
                </div>

                <div className="flex items-center justify-between gap-3 border-t pt-3">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <UserRound className="size-4" aria-hidden="true" />
                    مدير الفرع
                  </span>
                  <span className="font-medium text-foreground">
                    {branch.branchManagerName ?? "غير معين"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Users className="size-4" aria-hidden="true" />
                    المعلمون
                  </span>
                  <span className="font-medium tabular-nums text-foreground">
                    {branch.teachersCount}
                  </span>
                </div>
              </div>
            </SectionCard>
          ))}
        </div>
      )}
    </div>
  );
}