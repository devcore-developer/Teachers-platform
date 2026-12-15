"use client";

import { useState, useTransition } from "react";

import { setGeneralManagerCertificateSettingAction } from "@/app/actions/schools";
import {
  CERT_GM_SETTING_DESCRIPTION_AR,
  CERT_GM_SETTING_LABEL_AR,
} from "@/config/certificates";

/**
 * The school-level certificate settings toggle (SCHOOL_MANAGER control)
 * — showGeneralManagerOnCertificates. The switch flips the setting via
 * the server action, which RE-CHECKS authorization on every call and
 * returns the STORED value — the component state always follows the
 * server truth, never an optimistic guess.
 *
 * The setting is evaluated at ISSUANCE time: toggling it here never
 * rewrites previously issued certificates (their signatory snapshots
 * are frozen on the row).
 */
export function GeneralManagerSettingForm({
  schoolId,
  initialEnabled,
}: {
  schoolId: string;
  initialEnabled: boolean;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [pending, startTransition] = useTransition();

  function toggle(next: boolean) {
    if (pending || next === enabled) return;
    startTransition(async () => {
      const result = await setGeneralManagerCertificateSettingAction(
        schoolId,
        next
      );
      if (result.ok) {
        setEnabled(result.data.showGeneralManagerOnCertificates);
        setMessage({
          ok: true,
          text: next
            ? "تم التفعيل — الشهادات الصادرة من الآن فصاعدًا تحمل توقيع المدير العام كتوقيع إضافي."
            : "تم الإيقاف — الشهادات الصادرة من الآن فصاعدًا تعود للشكل السابق، والشهادات القديمة لا تتأثر.",
        });
      } else {
        setMessage({ ok: false, text: result.message ?? "تعذر حفظ الإعداد" });
      }
    });
  }

  return (
    <div>
      <p className="text-sm font-bold text-slate-800">
        {CERT_GM_SETTING_LABEL_AR}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">
        {CERT_GM_SETTING_DESCRIPTION_AR}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={CERT_GM_SETTING_LABEL_AR}
          disabled={pending}
          onClick={() => toggle(!enabled)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full px-1 transition disabled:cursor-not-allowed disabled:opacity-60 ${
            enabled ? "justify-end bg-[#1D5BD6]" : "justify-start bg-slate-300"
          }`}
        >
          <span className="inline-block size-4 transform rounded-full bg-white shadow-sm" />
        </button>
        <span
          className={`text-sm font-semibold ${
            enabled ? "text-[#1D5BD6]" : "text-slate-500"
          }`}
        >
          {enabled ? "مفعّل" : "متوقف"}
        </span>
        {pending ? (
          <span className="text-xs text-slate-400">جارٍ الحفظ…</span>
        ) : null}
      </div>

      {message ? (
        <p
          className={
            message.ok
              ? "mt-3 text-sm font-medium text-emerald-600"
              : "mt-3 text-sm font-medium text-red-600"
          }
          role="status"
        >
          {message.ok ? "✓ " : "✕ "}
          {message.text}
        </p>
      ) : null}

      <p className="mt-3 text-xs leading-relaxed text-slate-400">
        التوقيع الإضافي يُثبَّت على الشهادة وقت الإصدار — تغيير الإعداد
        لاحقًا لا يعيد كتابة الشهادات الصادرة مسبقًا، ولا يمس أرقام الشهادات
        أو رموز التحقق.
      </p>
    </div>
  );
}