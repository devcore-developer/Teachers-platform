"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus } from "lucide-react";

import { createBranchAction } from "@/app/actions/schools";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  ClassificationChecklist,
  toggleValue,
} from "@/components/schools/branches-manager";
import {
  branchGenderLabel,
  branchStageLabel,
  BRANCH_GENDERS,
  BRANCH_STAGES,
} from "@/lib/validation/schools";

interface AddBranchDialogProps {
  /**
   * The manager's OWN school id — always passed down from the server
   * page, where it comes from the session (never from the client). The
   * server action re-validates the actor's scope against the session
   * anyway, so a tampered value can only ever fail with FORBIDDEN.
   */
  schoolId: string;
  /**
   * ACTIVE BRANCH_MANAGER accounts of this school (server-fetched via
   * listBranchManagersOfSchool) — the manager picklist.
   */
  managers: { id: string; name: string }[];
}

/** Draft form values for the create dialog (kept in local state). */
interface AddBranchFormValues {
  nameAr: string;
  nameEn: string;
  /** Multi-select classifications — independent checkboxes, any combo. */
  stages: string[];
  genders: string[];
  /** "none" = بدون مدير حاليًا (mapped to "" by the server action). */
  branchManagerId: string;
}

const emptyForm: AddBranchFormValues = {
  nameAr: "",
  nameEn: "",
  stages: [],
  genders: [],
  branchManagerId: "none",
};

/**
 * "إضافة فرع جديد" — the prominent header action of the school
 * manager's branches page. Opens a dialog with the branch form and
 * persists through the EXISTING createBranch server action (same
 * service the platform admin uses), which re-runs the full Zod
 * validation, the same-school tenant fence (schoolScopeError) and the
 * manager↔school relation checks on every submit.
 *
 * Client-side validation mirrors the server rules for instant Arabic
 * feedback; server fieldErrors land on the same inputs. On success the
 * branches list and header statistics refresh immediately (the action
 * revalidates /branches and the dialog triggers router.refresh()).
 */
export function AddBranchDialog({ schoolId, managers }: AddBranchDialogProps) {
  const { toast } = useToast();
  const router = useRouter();
  // The dialog may be mounted twice (page header + empty state) — useId
  // keeps the field ids unique in the DOM for both label/for pairs.
  const idPrefix = React.useId();
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<AddBranchFormValues>(emptyForm);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  function openDialog() {
    setForm(emptyForm);
    setFormError(null);
    setFieldErrors({});
    setOpen(true);
  }

  function closeDialog() {
    setOpen(false);
  }

  /**
   * Mirror of the server rules (createBranchSchema + resolveStages) for
   * instant Arabic feedback — the server re-validates everything anyway.
   */
  function validateClientSide(values: AddBranchFormValues): Record<string, string> {
    const errors: Record<string, string> = {};
    if (values.nameAr.trim().length < 2) {
      errors.nameAr = "الاسم بالعربية يجب ألا يقل عن حرفين";
    } else if (values.nameAr.trim().length > 120) {
      errors.nameAr = "الاسم بالعربية طويل جدًا (الحد الأقصى 120 حرفًا)";
    }
    if (values.nameEn.trim().length > 120) {
      errors.nameEn = "الاسم بالإنجليزية طويل جدًا (الحد الأقصى 120 حرفًا)";
    }
    if (values.stages.length === 0) {
      errors.stages = "اختر مرحلة تعليمية واحدة على الأقل للفرع";
    }
    return errors;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    // 1. Client-side validation — same rules the server enforces.
    const clientErrors = validateClientSide(form);
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setFormError("تحقق من الحقول المدخلة ثم أعد المحاولة");
      return;
    }
    setFieldErrors({});

    // 2. Server-side validation + tenant-isolated persistence through
    //    the existing action (schoolScopeError runs on every call).
    setSaving(true);
    const formData = new FormData();
    formData.set("nameAr", form.nameAr);
    formData.set("nameEn", form.nameEn);
    // Multi-select checklist: repeated fields collected server-side.
    for (const stage of form.stages) formData.append("stages", stage);
    for (const gender of form.genders) formData.append("genders", gender);
    formData.set("branchManagerId", form.branchManagerId);
    // New branches start ACTIVE (the action maps "on" → true).
    formData.set("isActive", "on");

    const result = await createBranchAction(schoolId, formData);
    setSaving(false);

    if (result?.ok) {
      // 3. Success — Arabic toast + immediate refresh of the list and
      //    the header statistics (revalidatePath("/branches") in the
      //    action + a router refresh of the current page).
      toast({
        title: "تم إضافة الفرع بنجاح",
        description: `«${form.nameAr.trim()}» — ${
          form.stages.map(branchStageLabel).join("، ") || "بدون تصنيف"
        }`,
      });
      closeDialog();
      router.refresh();
    } else {
      setFormError(result?.message ?? "حدث خطأ غير متوقع — أعد المحاولة");
      if (result?.fieldErrors) setFieldErrors(result.fieldErrors);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => (value ? openDialog() : closeDialog())}>
      {/* The prominent header action — platform blue, next to the title. */}
      <DialogTrigger asChild>
        <Button onClick={openDialog}>
          <Plus className="size-4" aria-hidden="true" />
          إضافة فرع جديد
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-xl" dir="rtl">
        <DialogHeader className="text-start">
          <DialogTitle>إضافة فرع جديد</DialogTitle>
          <DialogDescription>
            سيُضاف الفرع دائمًا إلى مدرستك الحالية — لا يمكن إنشاء فرع لمدرسة أخرى من هذه الواجهة.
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
            <Label htmlFor={`${idPrefix}-nameAr`}>
              اسم الفرع بالعربية <span className="text-error">*</span>
            </Label>
            <Input
              id={`${idPrefix}-nameAr`}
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
            <Label htmlFor={`${idPrefix}-nameEn`}>
              الاسم بالإنجليزية
              <span className="ms-1 text-xs font-normal text-muted-foreground">(اختياري)</span>
            </Label>
            <Input
              id={`${idPrefix}-nameEn`}
              value={form.nameEn}
              onChange={(event) => setForm((f) => ({ ...f, nameEn: event.target.value }))}
              placeholder="First District Branch"
              dir="ltr"
            />
            {fieldErrors.nameEn && (
              <p className="text-xs font-semibold text-error" role="alert">
                {fieldErrors.nameEn}
              </p>
            )}
          </div>

          {/* Multi-select classification checklists — shared with the
              platform-admin branch dialog (identical behavior/design). */}
          <ClassificationChecklist
            legend="المراحل التعليمية"
            hint="— اختر كل ما ينطبق (يمكن اختيار أكثر من مرحلة)"
            options={BRANCH_STAGES}
            labeler={branchStageLabel}
            selected={form.stages}
            onToggle={(value) =>
              setForm((f) => ({ ...f, stages: toggleValue(f.stages, value) }))
            }
            name={`${idPrefix}-stages`}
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
            name={`${idPrefix}-genders`}
            error={fieldErrors.genders}
          />

          {/* Branch manager — ACTIVE BRANCH_MANAGER accounts of THIS school */}
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-manager`}>مدير الفرع</Label>
            {managers.length > 0 ? (
              <select
                id={`${idPrefix}-manager`}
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

          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              إضافة الفرع
            </Button>
            <Button type="button" variant="outline" onClick={closeDialog}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}