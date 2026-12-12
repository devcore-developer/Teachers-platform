"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import {
  CheckCircle2,
  Filter,
  Loader2,
  Search,
  UserCheck,
  UserMinus,
  XCircle,
} from "lucide-react";

import {
  assignItTeacherAction,
  removeItTeacherBranchManagerAction,
  removeItTeacherSupervisorAction,
  type ItActionState,
} from "@/app/actions/it";
import type { ItWorkspaceData, ItTeacherRow, ItSupervisorOption } from "@/lib/it/service";
import { StatusBadge } from "@/components/platform/status-badge";

const formatDate = (d: Date | null | undefined) =>
  d
    ? d.toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" })
    : "—";

/* ------------------------------------------------------------------ */
/* IT assignment workspace (client presentation only).                  */
/* Filters submit as GET params (works without JS); every assign /      */
/* transfer / remove posts to the server action, which re-checks the    */
/* tenant scope and roles server-side and revalidates this path.        */
/* The assignment is DIRECT: Educational Supervisor + Branch Manager —  */
/* NO branch selection anywhere in the form.                            */
/* ------------------------------------------------------------------ */

function FilterBar({
  branches,
  initial,
}: {
  branches: { id: string; nameAr: string }[];
  initial: { q: string; branchId: string; status: string };
}) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <div className="min-w-52 flex-1">
        <label
          htmlFor="it-q"
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          بحث بالاسم أو البريد
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="it-q"
            name="q"
            defaultValue={initial.q}
            placeholder="اسم المعلم أو بريده…"
            className="h-10 w-full rounded-xl border border-input bg-background ps-9 text-sm outline-none focus-visible:border-ring"
          />
        </div>
      </div>

      <div className="min-w-44">
        <label
          htmlFor="it-branch"
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          الفرع (معلومة مستقلة — للتصفية فقط)
        </label>
        <select
          id="it-branch"
          name="branchId"
          defaultValue={initial.branchId}
          className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring"
        >
          <option value="">كل الفروع</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nameAr}
            </option>
          ))}
        </select>
      </div>

      <div className="min-w-44">
        <label
          htmlFor="it-status"
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          حالة الإسناد
        </label>
        <select
          id="it-status"
          name="status"
          defaultValue={initial.status}
          className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring"
        >
          <option value="AWAITING">بانتظار الإسناد (مشرف أو مدير فرع)</option>
          <option value="UNASSIGNED">بدون مشرف</option>
          <option value="ASSIGNED">مُسنَدون لمشرف</option>
          <option value="ALL">الكل</option>
        </select>
      </div>

      <button
        type="submit"
        className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white transition-colors hover:bg-brand-700"
      >
        <Filter className="size-4" aria-hidden="true" />
        تصفية
      </button>
    </form>
  );
}

function SubmitButton({
  label,
  pendingLabel,
  variant = "primary",
  icon,
}: {
  label: string;
  pendingLabel: string;
  variant?: "primary" | "ghost";
  icon: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={
        variant === "primary"
          ? "inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-bold text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
          : "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
      }
    >
      {pending ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      ) : (
        icon
      )}
      {pending ? pendingLabel : label}
    </button>
  );
}

/**
 * The two-part assignment cell: Educational Supervisor + Branch Manager
 * selected TOGETHER and saved in one confirmed server action — the
 * assignment is DIRECT (users.branchManagerId), so there is NO branch
 * select here at all: the teacher's home branch stays an independent
 * fact and never gates this form. The two dropdowns list the school's
 * active supervisors and active Branch Managers (server-validated on
 * save — this UI is convenience, never the security boundary).
 */
function AssignCell({
  teacherId,
  currentSupervisorId,
  currentBranchManagerId,
  supervisors,
  branchManagers,
}: {
  teacherId: string;
  currentSupervisorId: string | null;
  currentBranchManagerId: string | null;
  supervisors: ItSupervisorOption[];
  branchManagers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [assignState, assignAction] = React.useActionState<
    ItActionState | null,
    FormData
  >(assignItTeacherAction, null);
  const [removeSupervisorState, removeSupervisorAction] = React.useActionState<
    ItActionState | null,
    FormData
  >(removeItTeacherSupervisorAction, null);
  const [removeManagerState, removeManagerAction] = React.useActionState<
    ItActionState | null,
    FormData
  >(removeItTeacherBranchManagerAction, null);

  React.useEffect(() => {
    if (
      assignState?.ok ||
      removeSupervisorState?.ok ||
      removeManagerState?.ok
    ) {
      router.refresh();
    }
  }, [
    assignState?.ok,
    removeSupervisorState?.ok,
    removeManagerState?.ok,
    router,
  ]);

  const feedback = assignState && !assignState.ok
    ? { ok: false, message: assignState.message }
    : assignState?.ok
      ? { ok: true, message: assignState.message }
      : removeSupervisorState && !removeSupervisorState.ok
        ? { ok: false, message: removeSupervisorState.message }
        : removeSupervisorState?.ok
          ? { ok: true, message: removeSupervisorState.message }
          : removeManagerState && !removeManagerState.ok
            ? { ok: false, message: removeManagerState.message }
            : removeManagerState?.ok
              ? { ok: true, message: removeManagerState.message }
              : null;

  return (
    <div className="flex flex-col items-stretch gap-2">
      <form action={assignAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="teacherId" value={teacherId} />
        <select
          name="supervisorId"
          defaultValue={currentSupervisorId ?? ""}
          required
          className="h-9 w-48 rounded-lg border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring"
          aria-label="المشرف التربوي"
        >
          <option value="" disabled>
            {supervisors.length === 0
              ? "لا يوجد مشرفون نشطون"
              : "اختر المشرف التربوي…"}
          </option>
          {supervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          name="branchManagerId"
          defaultValue={currentBranchManagerId ?? ""}
          required
          className="h-9 w-48 rounded-lg border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring"
          aria-label="مدير الفرع"
        >
          <option value="" disabled>
            {branchManagers.length === 0
              ? "لا يوجد مديرو فروع — أنشئ حسابًا أولًا"
              : "اختر مدير الفرع…"}
          </option>
          {branchManagers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <SubmitButton
          label={currentSupervisorId || currentBranchManagerId ? "تحديث الإسناد" : "إسناد كامل"}
          pendingLabel="جارٍ التنفيذ…"
          icon={<UserCheck className="size-3.5" aria-hidden="true" />}
        />
      </form>
      <div className="flex flex-wrap gap-2">
        {currentSupervisorId && (
          <form action={removeSupervisorAction}>
            <input type="hidden" name="teacherId" value={teacherId} />
            <SubmitButton
              label="إزالة إسناد المشرف"
              pendingLabel="جارٍ…"
              variant="ghost"
              icon={<UserMinus className="size-3.5" aria-hidden="true" />}
            />
          </form>
        )}
        {currentBranchManagerId && (
          <form action={removeManagerAction}>
            <input type="hidden" name="teacherId" value={teacherId} />
            <SubmitButton
              label="إزالة إسناد مدير الفرع"
              pendingLabel="جارٍ…"
              variant="ghost"
              icon={<UserMinus className="size-3.5" aria-hidden="true" />}
            />
          </form>
        )}
      </div>
      {feedback && (
        <p
          role="status"
          className={
            feedback.ok
              ? "flex items-center gap-1 text-xs font-bold text-success"
              : "flex items-center gap-1 text-xs font-bold text-error"
          }
        >
          {feedback.ok ? (
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
          ) : (
            <XCircle className="size-3.5" aria-hidden="true" />
          )}
          {feedback.message}
        </p>
      )}
    </div>
  );
}

export function AssignmentsClient({
  data,
  initial,
}: {
  data: ItWorkspaceData | null;
  initial: { q: string; branchId: string; status: string };
}) {
  if (!data) {
    return (
      <p className="rounded-xl border border-error/30 bg-error-soft px-4 py-3 text-sm font-semibold text-error">
        تعذّر تحميل قائمة المعلمين — تحقق من معايير التصفية ثم أعد المحاولة.
      </p>
    );
  }

  const pageHref = (page: number) => {
    const params = new URLSearchParams();
    if (initial.q) params.set("q", initial.q);
    if (initial.branchId) params.set("branchId", initial.branchId);
    params.set("status", initial.status);
    params.set("page", String(page));
    return `/it/assignments?${params.toString()}`;
  };

  return (
    <div className="space-y-5">
      <FilterBar branches={data.branches} initial={initial} />

      <div className="rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2.5">
          <p className="text-sm font-bold">
            {initial.status === "AWAITING"
              ? "بانتظار الإسناد (مشرف أو مدير فرع): "
              : initial.status === "UNASSIGNED"
                ? "بدون مشرف: "
                : initial.status === "ASSIGNED"
                  ? "مُسنَدون لمشرف: "
                  : "النتائج: "}
            {data.total} معلم
          </p>
          <p className="text-xs font-semibold text-muted-foreground">
            قائمة الانتظار الكلية: {data.awaitingCount} معلم
          </p>
          <p className="text-xs text-muted-foreground">
            صفحة {data.page} من {data.pageCount}
          </p>
        </div>

        {data.rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            لا يوجد معلمون مطابقون لهذه التصفية — {initial.status === "AWAITING" || initial.status === "UNASSIGNED" ? "كل معلمي مدرستك مكتملو الإسناد 🎉" : "جرّب توسيع البحث."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="px-4 py-2.5 text-start font-semibold">المعلم</th>
                  <th className="px-4 py-2.5 text-start font-semibold">مدير الفرع المباشر</th>
                  <th className="px-4 py-2.5 text-start font-semibold">الحالة</th>
                  <th className="px-4 py-2.5 text-start font-semibold">الإسناد (المشرف + مدير الفرع)</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((teacher: ItTeacherRow) => (
                  <tr key={teacher.id} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-bold">{teacher.name}</p>
                      <p className="text-xs text-muted-foreground" dir="ltr">
                        {teacher.email}
                      </p>
                      {teacher.viaRegistrationLink && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          سُجّل ذاتيًا: {formatDate(teacher.registeredAt)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-bold text-foreground">
                        {teacher.branchManager ? (
                          teacher.branchManager.name
                        ) : (
                          <span className="font-semibold text-warning">
                            لم يُسند لمدير فرع بعد
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        الفرع (مستقل):{" "}
                        {teacher.branchName ? (
                          <span className="font-semibold text-foreground">
                            {teacher.branchName}
                          </span>
                        ) : (
                          "غير محدد"
                        )}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge tone={teacher.isActive ? "success" : "neutral"}>
                          {teacher.isActive ? "نشط" : "موقوف"}
                        </StatusBadge>
                        <StatusBadge tone={teacher.isVerified ? "success" : "warning"}>
                          {teacher.isVerified ? "بريد موثّق" : "بانتظار التوثيق"}
                        </StatusBadge>
                        {teacher.assignmentComplete ? (
                          <StatusBadge tone="success">إسناد كامل</StatusBadge>
                        ) : (
                          <StatusBadge tone="warning">بانتظار الإسناد</StatusBadge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <AssignCell
                        teacherId={teacher.id}
                        currentSupervisorId={teacher.supervisor?.id ?? null}
                        currentBranchManagerId={teacher.branchManager?.id ?? null}
                        supervisors={data.supervisors}
                        branchManagers={data.branchManagers}
                      />
                      {teacher.supervisor && (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          المشرف الحالي:{" "}
                          <span className="font-bold text-foreground">
                            {teacher.supervisor.name}
                          </span>
                        </p>
                      )}
                      {teacher.supervisor && teacher.supervisorAssignedBy && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          أُسند بواسطة{" "}
                          <span className="font-semibold">
                            {teacher.supervisorAssignedBy}
                          </span>
                          {teacher.supervisorAssignedAt &&
                            ` في ${formatDate(teacher.supervisorAssignedAt)}`}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {data.pageCount > 1 && (
        <nav className="flex items-center justify-center gap-3" aria-label="تنقل الصفحات">
          {data.page > 1 && (
            <Link
              href={pageHref(data.page - 1)}
              className="rounded-lg border px-3 py-1.5 text-xs font-bold hover:bg-accent"
            >
              السابق
            </Link>
          )}
          <span className="text-xs text-muted-foreground">
            {data.page} / {data.pageCount}
          </span>
          {data.page < data.pageCount && (
            <Link
              href={pageHref(data.page + 1)}
              className="rounded-lg border px-3 py-1.5 text-xs font-bold hover:bg-accent"
            >
              التالي
            </Link>
          )}
        </nav>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        ملاحظة: الإسناد يمنح المشرف وصولًا لمعلمي مدرستك وفق قواعد النطاق
        الحالية، ويُسند مدير الفرع مباشرة للمعلم (يظهر توقيعه على شهاداته
        بعنوان «مدير المدرسة») — الإسناد لا يغيّر فرع المعلم ولا بياناته
        ولا حالة توثيق بريده.
      </p>
    </div>
  );
}