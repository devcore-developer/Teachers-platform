import { PageHeader } from "@/components/layout/page-header";
import { requireItCoordinatorContext } from "@/lib/auth/dev-admin";
import { listItWorkspace } from "@/lib/it/service";
import { itTeacherQuerySchema } from "@/lib/validation/it";
import { AssignmentsClient } from "./assignments-client";

export const metadata = {
  title: "إسناد المعلمين | منارة",
};

export const dynamic = "force-dynamic";

/**
 * IT coordinator — the CENTRAL teacher assignment workspace. Each teacher
 * is assigned BOTH organizational anchors in one confirmed action, both
 * DIRECT: an Educational Supervisor AND a Branch Manager — the form never
 * asks for a branch (the teacher's home branch is independent data). The
 * context (identity + school) comes from the session; listItWorkspace and
 * assignItTeacher FORCE the school scope server-side regardless of any
 * filter or payload tampering. Filters travel as query params so the
 * screen works without JavaScript.
 */
export default async function ItAssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireItCoordinatorContext();
  const params = await searchParams;

  const first = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v;

  const parsed = itTeacherQuerySchema.safeParse({
    q: first(params.q) ?? "",
    branchId: first(params.branchId) ?? "",
    status: first(params.status) ?? "AWAITING",
    page: first(params.page) ?? "1",
  });

  const query = parsed.success
    ? parsed.data
    : { status: "AWAITING" as const, page: 1 };

  const result = await listItWorkspace(ctx, query);
  const data = result.ok ? result.data : null;

  return (
    <div>
      <PageHeader
        title="إسناد المعلمين (المشرف ومدير الفرع)"
        description="المسار المركزي لاستكمال تنظيم المعلمين المسجلين: اختر لكل معلم مشرفه التربوي ومدير فرعه المباشر معًا واحفظ بضغطة واحدة — لا حاجة لاختيار فرع في هذا النموذج إطلاقًا. كل عملية تتحقق من انتماء المعلم والمشرف ومدير الفرع لمدرستك على الخادم، وتوقيع الشهادات يتبع مدير الفرع المُسند مباشرة."
        breadcrumbs={[
          { label: "الرئيسية" },
          { label: "تقنية المعلومات" },
          { label: "الإسناد" },
        ]}
      />
      <AssignmentsClient
        data={data}
        initial={{
          q: query.q ?? "",
          branchId: query.branchId ?? "",
          status: query.status ?? "AWAITING",
        }}
      />
    </div>
  );
}