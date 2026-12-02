import { FolderPlus } from "lucide-react";

import { SupervisorTrainingManageListing } from "@/app/supervision/training/manage-listing";
import { requireSupervisorContext } from "@/lib/supervision/training";

export const metadata = { title: "إدارة التدريب — تدريبات مدرستك" };

/**
 * Supervisor training directory — the ONE management surface for the
 * supervisor's own trainings (any status, drafts included), with
 * URL-driven search/filters, Open/Manage · Edit · Delete per card.
 *
 * The learner-facing catalog (الأكاديمية التدريبية /academy) NO LONGER
 * hosts this listing: /academy renders the PURE published-catalog view
 * there — identical to what teachers see — so the supervisor browses
 * the academy exactly as their teachers do, while management stays on
 * its own page. Creation happens through the ONE unified page
 * (/supervision/training/new); every row opens the SAME unified page
 * for editing — draft or published. The tenant fence (own school only)
 * is structural in the service layer.
 */
export default async function SupervisorTrainingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireSupervisorContext();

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
          <p className="mt-1 text-xs text-muted-foreground">
            تدريبات مدرستك — أنشئ تدريبًا كاملًا من صفحة واحدة (المعلومات
            والفيديوهات والمرفقات والاختبار وقياس الأثر) ثم انشره لمعلميك.
          </p>
        </div>
        <a
          href="/academy"
          className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3.5 py-2 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50"
        >
          الأكاديمية التدريبية — كما يراها المعلمون
        </a>
      </header>

      {/* The ONE unified listing (search/filters, Open · Edit · Delete,
          drafts included) — the management surface this page owns. */}
      <SupervisorTrainingManageListing
        ctx={ctx}
        q={flat.q}
        category={flat.category}
      />

      {/* The listing's header carries the primary «إنشاء تدريب جديد»
          button — no duplicate CTA here. */}

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <FolderPlus className="size-3.5 shrink-0" aria-hidden="true" />
        النشر يتطلب عنصر محتوى واحدًا على الأقل — والاختبار وأداة قياس الأثر
        يُضبطان من داخل الصفحة الموحدة نفسها.
      </p>
    </div>
  );
}