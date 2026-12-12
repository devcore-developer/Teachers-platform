"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, UserPlus } from "lucide-react";

import {
  createStaffAccountAction,
  listSchoolBranchesAction,
  type SchoolBranchOption,
  type UserFormState,
} from "@/app/actions/users";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "@/components/platform/section-card";
import { roleLabel } from "@/lib/auth/roles";
import { CREATABLE_ROLES_BY_ACTOR } from "@/lib/validation/users";

/* ------------------------------------------------------------------ */
/* Staff account creation (school-scoped). The role select offers ONLY  */
/* the roles the CURRENT actor may create (the client-safe mirror of    */
/* the service matrix) — SUPER_ADMIN is not an option anywhere in the   */
/* UI, and the service re-forces this server-side. Immediate activation:*/
/* the account is created VERIFIED — it signs in right away with the    */
/* admin-issued email + initial password (no confirmation email step).  */
/* ------------------------------------------------------------------ */
/* Branch options are SCHOOL-DRIVEN: for SUPER_ADMIN the school is a    */
/* runtime choice inside the form, so the options are fetched through   */
/* listSchoolBranchesAction on every school change (loading/error       */
/* states included). Branches that already have their one manager are   */
/* listed but disabled — one manager per branch; the service re-checks  */
/* it server-side.                                                      */
/* ------------------------------------------------------------------ */

interface StaffCreateFormProps {
  actorRole: string;
  /** Platform schools (SUPER_ADMIN only); empty for school-scoped admins. */
  schools: { id: string; nameAr: string; isActive: boolean }[];
  /** Fixed school for school-scoped administrators. */
  schoolId?: string;
  /** Active branch options of the TARGET school (server-rendered seed for school-scoped admins). */
  branches: SchoolBranchOption[];
}

function CreateSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} size="sm">
      <UserPlus className="size-4" aria-hidden="true" />
      {pending ? "جارٍ الإنشاء…" : "إنشاء الحساب"}
    </Button>
  );
}

export function StaffCreateForm({
  actorRole,
  schools,
  schoolId,
  branches,
}: StaffCreateFormProps) {
  const isSuperAdmin = actorRole === "SUPER_ADMIN";
  const creatableRoles = CREATABLE_ROLES_BY_ACTOR[actorRole] ?? [];
  const [state, formAction] = React.useActionState<UserFormState | null, FormData>(
    createStaffAccountAction,
    null
  );
  // The role select is controlled so the branch field can react: a
  // BRANCH_MANAGER account MUST be bound to a branch (server-enforced;
  // this hint keeps the form honest client-side too).
  const [selectedRole, setSelectedRole] = React.useState<string>("");
  const branchRequired = selectedRole === "BRANCH_MANAGER";
  // School selection drives the branch options (SUPER_ADMIN): selecting
  // a school fetches its ACTIVE branches and clears any stale branch pick.
  const [selectedSchoolId, setSelectedSchoolId] = React.useState(schoolId ?? "");
  const [branchOptions, setBranchOptions] = React.useState<SchoolBranchOption[]>(branches);
  const [branchesLoading, setBranchesLoading] = React.useState(false);
  const [branchesError, setBranchesError] = React.useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>("");

  React.useEffect(() => {
    // School-scoped admins keep their server-rendered options — their
    // school cannot change inside the form. SUPER_ADMIN fetches per
    // selection; an empty selection shows the "choose a school" hint.
    if (!isSuperAdmin || !selectedSchoolId) return;
    let cancelled = false;
    setBranchesLoading(true);
    setBranchesError(null);
    listSchoolBranchesAction(selectedSchoolId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.branches) {
          setBranchOptions(res.branches);
        } else {
          setBranchOptions([]);
          setBranchesError(res.message ?? "تعذر تحميل فروع المدرسة");
        }
      })
      .catch(() => {
        if (!cancelled) setBranchesError("تعذر تحميل فروع المدرسة — أعد اختيار المدرسة");
      })
      .finally(() => {
        if (!cancelled) setBranchesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, selectedSchoolId]);

  return (
    <SectionCard
      title="إنشاء حساب جديد"
      description="الأدوار المتاحة لك وفق صلاحيتك — يُنشأ الحساب موثّقًا وجاهزًا للدخول فورًا بالبريد وكلمة المرور الأولية."
    >
      <form action={formAction} className="space-y-4" noValidate>
        {state?.message && (
          <Alert
            variant={state.ok ? "default" : "destructive"}
            role={state.ok ? "status" : "alert"}
          >
            {state.ok && <CheckCircle2 className="size-4 text-success" aria-hidden="true" />}
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="staff-name">الاسم</Label>
            <Input id="staff-name" name="name" required placeholder="اسم المستخدم" />
            {state?.fieldErrors?.name && (
              <p className="text-xs font-semibold text-destructive">
                {state.fieldErrors.name}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="staff-email">البريد الإلكتروني</Label>
            <Input
              id="staff-email"
              name="email"
              type="email"
              dir="ltr"
              required
              placeholder="staff@school.edu"
            />
            {state?.fieldErrors?.email && (
              <p className="text-xs font-semibold text-destructive">
                {state.fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="staff-password">كلمة المرور الأولية</Label>
            <Input
              id="staff-password"
              name="password"
              type="password"
              dir="ltr"
              required
              placeholder="8 أحرف على الأقل + رقم"
            />
            {state?.fieldErrors?.password && (
              <p className="text-xs font-semibold text-destructive">
                {state.fieldErrors.password}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="staff-role">الدور</Label>
            <Select
              name="role"
              required
              onValueChange={(value) => setSelectedRole(value)}
            >
              <SelectTrigger id="staff-role" className="w-full">
                <SelectValue placeholder="اختر الدور" />
              </SelectTrigger>
              <SelectContent>
                {creatableRoles.map((role) => (
                  <SelectItem key={role} value={role}>
                    {roleLabel(role)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {state?.fieldErrors?.role && (
              <p className="text-xs font-semibold text-destructive">
                {state.fieldErrors.role}
              </p>
            )}
          </div>

          {isSuperAdmin ? (
            <div className="space-y-1.5">
              <Label htmlFor="staff-school">المدرسة</Label>
              <Select
                name="schoolId"
                required
                onValueChange={(value) => {
                  setSelectedSchoolId(value);
                  setSelectedBranchId("");
                }}
              >
                <SelectTrigger id="staff-school" className="w-full">
                  <SelectValue placeholder="اختر المدرسة" />
                </SelectTrigger>
                <SelectContent>
                  {schools.map((school) => (
                    <SelectItem key={school.id} value={school.id}>
                      {school.nameAr}
                      {!school.isActive ? " (موقوفة)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {state?.fieldErrors?.schoolId && (
                <p className="text-xs font-semibold text-destructive">
                  {state.fieldErrors.schoolId}
                </p>
              )}
            </div>
          ) : (
            <input type="hidden" name="schoolId" value={schoolId ?? ""} />
          )}

          <div className="space-y-1.5">
            <Label htmlFor="staff-branch">
              الفرع
              {branchRequired ? (
                <span className="ms-1 text-xs font-bold text-destructive">
                  (مطلوب لمدير الفرع)
                </span>
              ) : (
                <span className="ms-1 text-xs font-normal text-muted-foreground">
                  (اختياري)
                </span>
              )}
            </Label>
            {branchesLoading ? (
              <Input id="staff-branch" value="جارٍ تحميل فروع المدرسة…" disabled />
            ) : branchesError ? (
              <Input
                id="staff-branch"
                value="تعذر تحميل الفروع — أعد اختيار المدرسة"
                disabled
              />
            ) : branchOptions.length > 0 ? (
              <Select
                name="branchId"
                required={branchRequired}
                value={selectedBranchId}
                onValueChange={setSelectedBranchId}
              >
                <SelectTrigger id="staff-branch" className="w-full">
                  <SelectValue placeholder={branchRequired ? "اختر الفرع" : "بدون فرع"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">بدون فرع</SelectItem>
                  {branchOptions.map((branch) => (
                    <SelectItem
                      key={branch.id}
                      value={branch.id}
                      disabled={branch.hasManager}
                    >
                      {branch.nameAr}
                      {branch.hasManager ? " — لها مدير بالفعل" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="staff-branch"
                value={
                  isSuperAdmin && !selectedSchoolId
                    ? "تُعرض فروع المدرسة بعد اختيارها"
                    : "لا توجد فروع نشطة لهذه المدرسة"
                }
                disabled
              />
            )}
            {branchRequired &&
              !branchesLoading &&
              !branchesError &&
              branchOptions.length === 0 && (
                <p className="text-xs font-semibold text-destructive">
                  حساب مدير الفرع يتطلب فرعًا — أنشئ فرعًا أولًا من إدارة المدارس
                </p>
              )}
            {branchesError && (
              <p className="text-xs font-semibold text-destructive">{branchesError}</p>
            )}
            {state?.fieldErrors?.branchId && (
              <p className="text-xs font-semibold text-destructive">
                {state.fieldErrors.branchId}
              </p>
            )}
          </div>
        </div>

        <div>
          <CreateSubmitButton />
        </div>
      </form>
    </SectionCard>
  );
}