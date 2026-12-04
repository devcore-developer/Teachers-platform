import Link from "next/link";
import { ArrowRight, Eye, TriangleAlert, UserRound } from "lucide-react";

import { UnifiedTrainingEditor } from "@/app/supervision/training/unified/unified-editor";
import {
  canManageCourse,
  getSupervisorTrainingProgress,
  getSupervisorTrainingWorkspace,
  requireTrainingStaffContext,
} from "@/lib/supervision/training";

export const metadata = { title: "بناء ونشر التدريب — الصفحة الموحدة" };

/**
 * Unified training workspace — the ONE management page per training
 * (draft AND published), now shared by the training staff:
 *   • the OWNER supervisor and the two school managers
 *     (SCHOOL_MANAGER / DEVELOPMENT_OFFICE_MANAGER) get the full editor;
 *   • any OTHER supervisor of the same school gets the SAME page in
 *     READ-ONLY mode (view course details, content, lessons — no
 *     enabled editing controls); every mutation is re-verified
 *     server-side via canManageCourse, so the readOnly flag here is
 *     honest UI, never the security boundary.
 * Everything the editor renders comes from getSupervisorTrainingWorkspace
 * (tenant-fenced); the creator is shown for accountability.
 */
export default async function SupervisorTrainingEditorPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const ctx = await requireTrainingStaffContext();
  const workspace = await getSupervisorTrainingWorkspace(ctx, courseId);

  if (!workspace.ok) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border bg-card p-8 text-center">
        <TriangleAlert className="mx-auto size-8 text-destructive" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-black text-foreground">
          التدريب غير متاح
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{workspace.message}</p>
        <Link
          href="/supervision/training"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
        >
          <ArrowRight className="size-4" aria-hidden="true" />
          العودة إلى إدارة التدريب
        </Link>
      </div>
    );
  }

  /* SERVER-resolved manage permission: owner supervisor or the two
   * school managers — computed from the DB creator id, never from the
   * client. */
  const canManage = canManageCourse(ctx, workspace.data.course);

  // Read-only participation/results aggregation — a failure here must
  // never block editing, so the editor simply renders without it.
  const progress = await getSupervisorTrainingProgress(ctx, courseId);

  return (
    <div className="space-y-3">
      {/* Creator attribution banner — visible to EVERY viewer, always. */}
      <div className="mx-auto w-full max-w-4xl flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-600/20 bg-brand-600/[0.06] px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          <UserRound className="size-3.5 text-brand-600" aria-hidden="true" />
          منشئ التدريب:{" "}
          <span className="text-brand-700">{workspace.data.course.creatorName}</span>
        </p>
        {!canManage && (
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground">
            <Eye className="size-3.5" aria-hidden="true" />
            عرض فقط — التعديل متاح لمنشئ التدريب ومديري المدرسة
          </p>
        )}
      </div>

      <UnifiedTrainingEditor
        workspace={workspace.data}
        progress={progress.ok ? progress.data : null}
        canManage={canManage}
      />
    </div>
  );
}