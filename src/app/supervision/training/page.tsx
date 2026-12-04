import { FolderPlus, ShieldCheck } from "lucide-react";

import { SupervisorTrainingManageListing } from "@/app/supervision/training/manage-listing";
import { requireTrainingStaffContext } from "@/lib/supervision/training";

export const metadata = { title: "إدارة التدريب — تدريبات مدرستك" };

/**
 * Supervisor training directory — the ONE management surface for the
 * school's supervisor-created trainings, serving three roles through
 * ONE page:
 *   • EDUCATIONAL_SUPERVISOR sees every supervisor-created course of
 *     their school — their OWN courses with full Edit/Delete, their
 *     colleagues' courses VIEW-ONLY (ownership enforced server-side on
 *     every mutation, not just here in the UI);
 *   • SCHOOL_MANAGER (المدير العام) and DEVELOPMENT_OFFICE_MANAGER see
 *     the same directory with management actions on EVERY row.
 *
 * The learner-facing catalog (الأكاديمية التدريبية /academy) NO LONGER
 * hosts this listing: /academy renders the PURE published-catalog view
 * there — identical to what teachers see. Creation stays supervisor-
 * only (/supervision/training/new); managers create courses through
 * the existing /academy/manage admin surface. The tenant fence (own
 * school only) is structural in the service layer.
 */
export default async function SupervisorTrainingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireTrainingStaffContext();
  const isSupervisor = ctx.role === "EDUCATIONAL_SUPERVISOR";

  const params = await searchParams;
  const flat = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      key,
      Array.isArray(value) ? (value[0] ?? "") : (value ?? ""),
    ])
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-foreground">إدارة التدريب</h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            {isSupervisor
              ? "تدريبات مشرفي مدرستك — تدريباتك بالتعديل والحذف الكامل، وتدريبات زملائك للاطلاع والاستئذان فقط (الحقوق مفروضة على الخادم)."
              : "كل تدريبات المشرفين في مدرستك — صلاحية إدارة كاملة: التفاصيل والمحتوى والفيديوهات والمرفقات والاختبار والأرشفة، مع اسم منشئ كل تدريب للمساءلة."}
          </p>
        </div>
        {!isSupervisor && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-brand-600/30 bg-brand-600/10 px-3 py-2 text-[11px] font-bold text-brand-700">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            صلاحية إدارة على مستوى المدرسة
          </span>
        )}
        <a
          href="/academy"
          className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3.5 py-2 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50"
        >
          الأكاديمية التدريبية — كما يراها المعلمون
        </a>
      </header>

      {/* The ONE unified listing (creator-stamped, ownership-aware
          Open · Edit · Delete) — the management surface this page owns. */}
      <SupervisorTrainingManageListing
        ctx={ctx}
        q={flat.q}
        category={flat.category}
      />

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <FolderPlus className="size-3.5 shrink-0" aria-hidden="true" />
        النشر يتطلب عنصر محتوى واحدًا على الأقل — والاختبار وأداة قياس الأثر
        يُضبطان من داخل الصفحة الموحدة نفسها.
      </p>
    </div>
  );
}