"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { Briefcase, Check, Eye, EyeOff, GraduationCap, Loader2 } from "lucide-react";

import { registerAction, type AuthFormState } from "@/app/actions/auth";
import {
  REGISTRATION_CHOICE_TEACHER_DESC_AR,
  REGISTRATION_CHOICE_TEACHER_TITLE_AR,
  REGISTRATION_CHOICE_TRAINEE_DESC_AR,
  REGISTRATION_CHOICE_TRAINEE_TITLE_AR,
} from "@/config/trainee";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending || disabled}
      className="h-11 w-full rounded-xl bg-gradient-to-l from-brand-600 to-brand-500 text-[15px] font-bold shadow-lg shadow-brand-600/25 transition-all hover:shadow-xl hover:shadow-brand-600/30 hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {pending ? "جارٍ إنشاء الحساب…" : "إنشاء حسابي"}
    </Button>
  );
}

/** Password field with an inline show/hide toggle (gate-screen style). */
function PasswordField({
  id,
  label,
  name,
  autoComplete,
  placeholder,
  errorId,
  error,
}: {
  id: string;
  label: string;
  name: string;
  autoComplete: string;
  placeholder: string;
  errorId: string;
  error?: string;
}) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={show ? "text" : "password"}
          dir="ltr"
          autoComplete={autoComplete}
          placeholder={placeholder}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className="h-11 w-full rounded-xl bg-background pe-10 text-[15px] aria-[invalid=true]:border-destructive"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
          aria-pressed={show}
          className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {show ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {error && (
        <p id={errorId} className="text-xs font-semibold text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function TextField({
  id,
  label,
  name,
  type = "text",
  autoComplete,
  placeholder,
  hint,
  required = false,
  dir,
}: {
  id: string;
  label: React.ReactNode;
  name: string;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  dir?: "ltr" | "rtl";
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <Input
        id={id}
        name={name}
        type={type}
        dir={dir}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required={required}
        className="h-11 w-full rounded-xl bg-background text-[15px]"
      />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

const formatDate = (d: Date) =>
  d.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

/**
 * Learner self-registration form with the EXPLICIT category choice at
 * the top: Teacher (معلم) or Administrative Trainee (متدرب إداري).
 *
 * The choice is a UI routing hint only — the server action re-routes by
 * the learnerCategory field and the service layer assigns the account
 * identity (role + learner category) exclusively. The school
 * association rides ONLY on the hidden token and is re-resolved
 * server-side; nothing here is trusted.
 *
 * TEACHER selection renders the EXACT previous teacher form (same
 * fields, same optional stage/subject, same school-level note) — the
 * teacher flow is unchanged. TRAINEE selection collects only the
 * personal credentials — no teacher profile, no branch/supervisor
 * fields, and an honest note that the trainee account is a pure
 * learner attached to the school.
 */
export function RegisterForm({
  token,
  expiresAt,
}: {
  token: string;
  expiresAt: Date | null;
}) {
  const [state, formAction] = React.useActionState<AuthFormState | null, FormData>(
    registerAction,
    null
  );
  const [choice, setChoice] = React.useState<"TEACHER" | "ADMIN_TRAINEE" | null>(
    null
  );

  const fieldError = (key: string) =>
    state?.fieldErrors?.[key] ? (
      <p className="text-xs font-semibold text-destructive">
        {state.fieldErrors[key]}
      </p>
    ) : null;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {/* The chosen learner category — server re-validates and routes. */}
      <input type="hidden" name="learnerCategory" value={choice ?? ""} />

      {state && !state.ok && state.message && (
        <p
          role="alert"
          className="rounded-xl border border-error/30 bg-error-soft px-4 py-3 text-sm font-semibold text-error"
        >
          {state.message}
        </p>
      )}

      {expiresAt && (
        <p className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          هذا الرابط سارٍ حتى {formatDate(expiresAt)} — أكمل التسجيل قبل انتهاء
          صلاحيته.
        </p>
      )}

      {/* ── Learner category choice (required, explicit) ── */}
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-bold text-foreground">
          نوع الحساب — اختر فئة التسجيل
        </legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            role="radio"
            aria-checked={choice === "TEACHER"}
            onClick={() => setChoice("TEACHER")}
            className={`rounded-xl border p-3.5 text-right transition-all ${
              choice === "TEACHER"
                ? "border-brand-600 bg-brand-50/60 ring-2 ring-brand-600/20"
                : "border-border bg-background hover:border-brand-400"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                <Briefcase className="size-4 text-brand-600" aria-hidden="true" />
                {REGISTRATION_CHOICE_TEACHER_TITLE_AR}
              </span>
              {choice === "TEACHER" ? (
                <Check className="size-4 text-brand-600" aria-hidden="true" />
              ) : null}
            </span>
            <span className="mt-1.5 block text-[11px] leading-relaxed text-muted-foreground">
              {REGISTRATION_CHOICE_TEACHER_DESC_AR}
            </span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={choice === "ADMIN_TRAINEE"}
            onClick={() => setChoice("ADMIN_TRAINEE")}
            className={`rounded-xl border p-3.5 text-right transition-all ${
              choice === "ADMIN_TRAINEE"
                ? "border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-600/20"
                : "border-border bg-background hover:border-emerald-400"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                <GraduationCap
                  className="size-4 text-emerald-600"
                  aria-hidden="true"
                />
                {REGISTRATION_CHOICE_TRAINEE_TITLE_AR}
              </span>
              {choice === "ADMIN_TRAINEE" ? (
                <Check className="size-4 text-emerald-600" aria-hidden="true" />
              ) : null}
            </span>
            <span className="mt-1.5 block text-[11px] leading-relaxed text-muted-foreground">
              {REGISTRATION_CHOICE_TRAINEE_DESC_AR}
            </span>
          </button>
        </div>
      </fieldset>

      {/* ── Shared credentials (both categories) ── */}
      {choice ? (
        <>
          <TextField
            id="register-name"
            label="الاسم الكامل"
            name="name"
            autoComplete="name"
            placeholder="الاسم كما يظهر في وثائق المدرسة"
            required
          />
          {fieldError("name")}
          <TextField
            id="register-email"
            label="البريد الإلكتروني"
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            placeholder="name@example.com"
            required
          />
          {fieldError("email")}
          <PasswordField
            id="register-password"
            label="كلمة المرور"
            name="password"
            autoComplete="new-password"
            placeholder="8 أحرف على الأقل مع حرف ورقم"
            errorId="register-password-error"
            error={state?.fieldErrors?.password}
          />
          <PasswordField
            id="register-confirm-password"
            label="تأكيد كلمة المرور"
            name="confirmPassword"
            autoComplete="new-password"
            placeholder="أعد إدخال كلمة المرور"
            errorId="register-confirm-error"
            error={state?.fieldErrors?.confirmPassword}
          />
        </>
      ) : null}

      {/* ── TEACHER path — the exact previous teacher fields ── */}
      {choice === "TEACHER" ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              id="register-stage"
              label={
                <>
                  المرحلة التعليمية{" "}
                  <span className="font-normal text-muted-foreground">
                    (اختياري)
                  </span>
                </>
              }
              name="stage"
              placeholder="مثال: المرحلة الابتدائية"
            />
            <TextField
              id="register-subject"
              label={
                <>
                  التخصص{" "}
                  <span className="font-normal text-muted-foreground">
                    (اختياري)
                  </span>
                </>
              }
              name="subject"
              placeholder="مثال: الرياضيات"
            />
          </div>
          <p className="rounded-xl border bg-muted/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            التسجيل يتم على مستوى المدرسة — لا تحتاج لاختيار فرع أو مشرف. بعد
            إنشاء حسابك سيُسندك منسق تقنية المعلومات في مدرستك إلى فرعك ومشرفك
            التربوي لتكتمل جهوزيتك داخل المنصة.
          </p>
        </>
      ) : null}

      {/* ── TRAINEE path — honest learner-only note ── */}
      {choice === "ADMIN_TRAINEE" ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-emerald-900">
          حساب المتدرب الإداري حساب تدريب خالص مرتبط بمدرستك مباشرة — لا ملف
          معلم ولا مشرف تربوي ولا مدير فرع ولا فرعية، ولن يظهر في طوابير إسناد
          المعلمين. ستدرب على دورات مدرستك وتحصل على شهادات المتدربين عند
          استيفاء المتطلبات.
        </p>
      ) : null}

      <SubmitButton disabled={choice === null} />
    </form>
  );
}