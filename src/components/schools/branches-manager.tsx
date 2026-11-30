"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronRight, Loader2, Pencil, Plus, School as SchoolIcon, UserRound } from "lucide-react";

import {
  createBranchAction,
  setBranchActiveAction,
  updateBranchAction,
} from "@/app/actions/schools";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/platform/status-badge";
import { EmptyState } from "@/components/platform/empty-state";
import { SectionCard } from "@/components/platform/section-card";
import {
  branchGenderLabel,
  branchStageLabel,
  BRANCH_GENDERS,
  BRANCH_STAGES,
  gendersCsvLabels,
  stagesCsvLabels,
} from "@/lib/validation/schools";
import type { BranchListItem } from "@/lib/schools/dto";

interface BranchesManagerProps {
  schoolId: string;
  branches: BranchListItem[];
  /** BRANCH_MANAGER accounts of this school — the manager picklist. */
  managers: { id: string; name: string }[];
}

interface BranchDialogState {
  open: boolean;
  editing: BranchListItem | null;
}

/** Draft form values for the branch dialog (kept in local state). */
interface BranchFormValues {
  nameAr: string;
  nameEn: string;
  /** Multi-select classifications — independent checkboxes, any combo. */
  stages: string[];
  genders: string[];
  /** "none" = بدون مدير (clears on edit; empty on create). */
  branchManagerId: string;
  isActive: boolean;
}

const emptyForm: BranchFormValues = {
  nameAr: "",
  nameEn: "",
  stages: [],
  genders: [],
  branchManagerId: "none",
  isActive: true,
};

/** Toggle a classification key in a checked list (shared form helper). */
export function toggleValue(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

/**
 * One multi-select classification group — a CHECKLIST, not a dropdown:
 * every option is an independent toggle so any combination is valid
 * (e.g. ابتدائي+متوسط+ثانوي+بنين). Selected chips fill with the platform
 * blue and show a check; unselected chips stay outline (clear visual
 * distinction, blue brand identity, RTL-native). Exported for reuse by
 * the school-manager "الفروع" add-branch dialog.
 */
export function ClassificationChecklist({
  legend,
  hint,
  options,
  labeler,
  selected,
  onToggle,
  name,
  required,
  error,
}: {
  legend: string;
  hint: string;
  options: readonly string[];
  labeler: (value: string) => string;
  selected: string[];
  onToggle: (value: string) => void;
  name: string;
  required?: boolean;
  error?: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">
        {legend}
        {required ? <span className="text-error"> *</span> : null}
        <span className="ms-1 text-xs font-normal text-muted-foreground">{hint}</span>
      </legend>
      <div className="flex flex-wrap gap-2" role="group" aria-label={legend}>
        {options.map((option) => {
          const isSelected = selected.includes(option);
          return (
            <label
              key={option}
              className={
                isSelected
                  ? "inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border-2 border-brand-600 bg-brand-600 px-3.5 py-2 text-sm font-bold text-white shadow-sm transition-colors"
                  : "inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border-2 border-input bg-background px-3.5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-brand-400"
              }
            >
              <input
                type="checkbox"
                name={name}
                value={option}
                checked={isSelected}
                onChange={() => onToggle(option)}
                className="sr-only"
                aria-pressed={isSelected}
              />
              {isSelected && <Check className="size-3.5" aria-hidden="true" />}
              {labeler(option)}
            </label>
          );
        })}
      </div>
      {error && (
        <p className="text-xs font-semibold text-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * Branch management inside the school details view: list, create, edit,
 * MULTI-SELECT classifications (stages + gender checklists), assign the
 * branch's manager and activate/deactivate. Every mutation runs through
 * the server actions, which re-validate the branch↔school relationship
 * and the manager↔school relationship on the server — a branch can
 * never be attached to a different school or a foreign manager.
 */
export function BranchesManager({ schoolId, branches, managers }: BranchesManagerProps) {
  const { toast } = useToast();
  const [dialog, setDialog] = React.useState<BranchDialogState>({
    open: false,
    editing: null,
  });
  const [form, setForm] = React.useState<BranchFormValues>(emptyForm);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  function openCreate() {
    setForm(emptyForm);
    setFormError(null);
    setFieldErrors({});
    setDialog({ open: true, editing: null });
  }

  function openEdit(branch: BranchListItem) {
    setForm({
      nameAr: branch.nameAr,
      nameEn: branch.nameEn ?? "",
      // Preserve the persisted selections when editing an existing branch:
      // parse the stored CSVs back into checked keys (legacy rows with
      // only the single stage keep that stage checked).
      stages: BRANCH_STAGES.filter((stage) =>
        stagesCsvLabels(branch.stagesCsv).includes(branchStageLabel(stage))
      ).length > 0
        ? BRANCH_STAGES.filter((stage) =>
            stagesCsvLabels(branch.stagesCsv).includes(branchStageLabel(stage))
          )
        : [branch.stage],
      genders: BRANCH_GENDERS.filter((gender) =>
        gendersCsvLabels(branch.gendersCsv).includes(branchGenderLabel(gender))
      ),
      branchManagerId: branch.branchManagerId ?? "none",
      isActive: branch.isActive,
    });
    setFormError(null);
    setFieldErrors({});
    setDialog({ open: true, editing: branch });
  }

  function closeDialog() {
    setDialog({ open: false, editing: null });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});

    const formData = new FormData();
    formData.set("nameAr", form.nameAr);
    formData.set("nameEn", form.nameEn);
    // Multi-select checklist: repeated fields collected server-side.
    for (const stage of form.stages) formData.append("stages", stage);
    for (const gender of form.genders) formData.append("genders", gender);
    formData.set("branchManagerId", form.branchManagerId);
    if (!dialog.editing) formData.set("isActive", form.isActive ? "on" : "off");
    if (dialog.editing) formData.set("branchId", dialog.editing.id);

    const result = dialog.editing
      ? await updateBranchAction(schoolId, formData)
      : await createBranchAction(schoolId, formData);

    setSaving(false);

    if (result?.ok) {
      toast({
        title: dialog.editing ? "تم تحديث الفرع" : "تم إضافة الفرع",
        description: `«${form.nameAr}» — ${
          form.stages.map(branchStageLabel).join("، ") || "بدون تصنيف"
        }`,
      });
      closeDialog();
    } else {
      setFormError(result?.message ?? "حدث خطأ غير متوقع — أعد المحاولة");
      if (result?.fieldErrors) setFieldErrors(result.fieldErrors);
    }
  }

  function handleToggle(branch: BranchListItem) {
    setTogglingId(branch.id);
    const next = !branch.isActive;
    // Optimistic-free approach: wait for the server result, then let
    // revalidation refresh the row state.
    (async () => {
      const result = await setBranchActiveAction(schoolId, branch.id, next);
      setTogglingId(null);
      if (result?.ok) {
        toast({
          title: next ? "تم تفعيل الفرع" : "تم إيقاف الفرع",
          description: `«${branch.nameAr}»`,
        });
      } else {
        toast({
          title: "تعذر تغيير حالة الفرع",
          description: result?.message ?? "حدث خطأ غير متوقع — أعد المحاولة",
          variant: "destructive",
        });
      }
    })();
  }

  function classificationChips(branch: BranchListItem) {
    const labels = [
      ...stagesCsvLabels(branch.stagesCsv),
      ...gendersCsvLabels(branch.gendersCsv),
    ];
    if (labels.length === 0) {
      return <span className="text-xs text-muted-foreground">{branchStageLabel(branch.stage)}</span>;
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {labels.map((label) => (
          <span
            key={label}
            className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700"
          >
            {label}
          </span>
        ))}
      </div>
    );
  }

  return (
    <SectionCard
      title="فروع المدرسة"
      description="الفروع التعليمية التابعة لهذه المدرسة — تصنيفات متعددة (مراحل + بنين/بنات) ومدير لكل فرع؛ أسماء الفروع فريدة داخل المدرسة."
      action={
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-4" aria-hidden="true" />
          إضافة فرع
        </Button>
      }
    >
      {branches.length === 0 ? (
        <EmptyState
          icon={SchoolIcon}
          title="لا توجد فروع بعد"
          description="أضف أول فرع لهذه المدرسة وحدّد تصنيفاته: المراحل التعليمية و البنين/البنات."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="size-4" aria-hidden="true" />
              إضافة فرع
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden rounded-xl border md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="py-3 ps-4">الفرع</TableHead>
                  <TableHead className="py-3">التصنيفات</TableHead>
                  <TableHead className="py-3">مدير الفرع</TableHead>
                  <TableHead className="py-3">الحالة</TableHead>
                  <TableHead className="py-3">أُضيف في</TableHead>
                  <TableHead className="py-3 pe-4 text-end">إجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.map((branch) => (
                  <TableRow key={branch.id}>
                    <TableCell className="py-3 ps-4">
                      <p className="text-sm font-bold text-foreground">{branch.nameAr}</p>
                      {branch.nameEn && (
                        <p className="text-xs text-muted-foreground" dir="ltr">
                          {branch.nameEn}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="py-3">{classificationChips(branch)}</TableCell>
                    <TableCell className="py-3">
                      {branch.branchManagerName ? (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                          <UserRound className="size-3.5 text-brand-600" aria-hidden="true" />
                          {branch.branchManagerName}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">لم يُعيَّن بعد</span>
                      )}
                    </TableCell>
                    <TableCell className="py-3">
                      {branch.isActive ? (
                        <StatusBadge tone="success">نشط</StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">موقوف</StatusBadge>
                      )}
                    </TableCell>
                    <TableCell className="py-3">
                      <span className="text-sm tabular-nums text-muted-foreground">
                        {branch.createdAtLabel}
                      </span>
                    </TableCell>
                    <TableCell className="py-3 pe-4">
                      <div className="flex items-center justify-end gap-2">
                        <Switch
                          checked={branch.isActive}
                          onCheckedChange={() => handleToggle(branch)}
                          disabled={togglingId === branch.id}
                          aria-label={
                            branch.isActive
                              ? `إيقاف فرع ${branch.nameAr}`
                              : `تفعيل فرع ${branch.nameAr}`
                          }
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(branch)}
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                          تعديل
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-3 md:hidden" role="list" aria-label="قائمة الفروع">
            {branches.map((branch) => (
              <li key={branch.id} className="rounded-xl border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-sm font-bold text-foreground">
                      {branch.nameAr}
                    </p>
                    {branch.nameEn && (
                      <p className="truncate text-xs text-muted-foreground" dir="ltr">
                        {branch.nameEn}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      المدير: {branch.branchManagerName ?? "لم يُعيَّن بعد"}
                    </p>
                  </div>
                  {branch.isActive ? (
                    <StatusBadge tone="success">نشط</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">موقوف</StatusBadge>
                  )}
                </div>
                <div className="mt-3">{classificationChips(branch)}</div>
                <div className="mt-3 flex items-center justify-between border-t pt-3">
                  <Switch
                    checked={branch.isActive}
                    onCheckedChange={() => handleToggle(branch)}
                    disabled={togglingId === branch.id}
                    aria-label={branch.isActive ? `إيقاف فرع ${branch.nameAr}` : `تفعيل فرع ${branch.nameAr}`}
                  />
                  <Button variant="outline" size="sm" onClick={() => openEdit(branch)}>
                    <Pencil className="size-3.5" aria-hidden="true" />
                    تعديل
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* Create / edit dialog */}
      <Dialog open={dialog.open} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="sm:max-w-xl" dir="rtl">
          <DialogHeader className="text-start">
            <DialogTitle>
              {dialog.editing ? `تعديل فرع «${dialog.editing.nameAr}»` : "إضافة فرع جديد"}
            </DialogTitle>
            <DialogDescription>
              الفروع تابعة دائمًا للمدرسة الحالية — لا يمكن نقل فرع إلى مدرسة أخرى من هذه الواجهة.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <p
                className="rounded-lg border border-error/30 bg-error-soft px-3 py-2.5 text-xs font-semibold text-error"
                role="alert"
              >
                {formError}
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="branch-nameAr">
                اسم الفرع بالعربية <span className="text-error">*</span>
              </Label>
              <Input
                id="branch-nameAr"
                value={form.nameAr}
                onChange={(event) => setForm((f) => ({ ...f, nameAr: event.target.value }))}
                placeholder="مثال: فرع المنطقة الأولى"
                required
                aria-invalid={Boolean(fieldErrors.nameAr)}
              />
              {fieldErrors.nameAr && (
                <p className="text-xs font-semibold text-error" role="alert">
                  {fieldErrors.nameAr}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="branch-nameEn">
                الاسم بالإنجليزية
                <span className="ms-1 text-xs font-normal text-muted-foreground">(اختياري)</span>
              </Label>
              <Input
                id="branch-nameEn"
                value={form.nameEn}
                onChange={(event) => setForm((f) => ({ ...f, nameEn: event.target.value }))}
                placeholder="First District Branch"
                dir="ltr"
              />
            </div>

            {/* Multi-select classification checklists — independent toggles */}
            <ClassificationChecklist
              legend="المرحلة التعليمية"
              hint="— اختر كل ما ينطبق (يمكن اختيار أكثر من مرحلة)"
              options={BRANCH_STAGES}
              labeler={branchStageLabel}
              selected={form.stages}
              onToggle={(value) =>
                setForm((f) => ({ ...f, stages: toggleValue(f.stages, value) }))
              }
              name="stages"
              required
              error={fieldErrors.stages}
            />
            <ClassificationChecklist
              legend="التصنيف"
              hint="— اختر كل ما ينطبق (بنين و/أو بنات)"
              options={BRANCH_GENDERS}
              labeler={branchGenderLabel}
              selected={form.genders}
              onToggle={(value) =>
                setForm((f) => ({ ...f, genders: toggleValue(f.genders, value) }))
              }
              name="genders"
              error={fieldErrors.genders}
            />

            {/* Branch manager — BRANCH_MANAGER accounts of THIS school */}
            <div className="space-y-2">
              <Label htmlFor="branch-manager">مدير الفرع</Label>
              {managers.length > 0 ? (
                <select
                  id="branch-manager"
                  value={form.branchManagerId}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, branchManagerId: event.target.value }))
                  }
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring"
                  aria-invalid={Boolean(fieldErrors.branchManagerId)}
                >
                  <option value="none">بدون مدير حاليًا</option>
                  {managers.map((manager) => (
                    <option key={manager.id} value={manager.id}>
                      {manager.name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  لا توجد حسابات «مدير الفرع» في مدرستك بعد — أنشئها من إدارة المستخدمين ثم أعد التعيين.
                </p>
              )}
              {fieldErrors.branchManagerId && (
                <p className="text-xs font-semibold text-error" role="alert">
                  {fieldErrors.branchManagerId}
                </p>
              )}
            </div>

            {!dialog.editing && (
              <div className="flex items-center justify-between rounded-xl border bg-muted/40 p-3.5">
                <div className="space-y-0.5">
                  <Label htmlFor="branch-active" className="text-sm font-bold">
                    تفعيل الفرع بعد الإضافة
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    الفروع الموقوفة تظهر في القائمة لكنها غير جاهزة للتشغيل.
                  </p>
                </div>
                <Switch
                  id="branch-active"
                  checked={form.isActive}
                  onCheckedChange={(checked) => setForm((f) => ({ ...f, isActive: checked }))}
                  aria-label="تفعيل الفرع بعد الإضافة"
                />
              </div>
            )}

            <DialogFooter className="gap-2 sm:justify-start">
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                {dialog.editing ? "حفظ التعديلات" : "إضافة الفرع"}
              </Button>
              <Button type="button" variant="outline" onClick={closeDialog}>
                إلغاء
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Back to directory */}
      <p className="mt-4 text-xs text-muted-foreground">
        <Link
          href="/schools"
          className="inline-flex items-center gap-1 font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          <ChevronRight className="size-3.5" aria-hidden="true" />
          العودة إلى دليل المدارس
        </Link>
      </p>
    </SectionCard>
  );
}