"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { UserX } from "lucide-react";

import { deleteUserAccountAction } from "@/app/actions/users";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

/* ------------------------------------------------------------------ */
/* Account deletion trigger (management views). Presentation only —     */
/* the server re-enforces the full authorization contract: actor set    */
/* (SUPER_ADMIN + SCHOOL_MANAGER), self-deletion ban, SUPER_ADMIN-row   */
/* protection and the school fence. A hidden button is convenience,     */
/* never the security boundary.                                         */
/*                                                                      */
/* Suspended-accounts management: the SAME deletion is offered on       */
/* suspended rows (isActive = false) — the service has no active-only   */
/* restriction; suspended rows label the trigger «حذف نهائي».           */
/* ------------------------------------------------------------------ */

interface UserDeleteButtonProps {
  userId: string;
  userName: string;
  userEmail: string;
  /** Arabic role label of the target (resolved server-side). */
  roleLabel: string;
  /** Arabic school name of the target (null = platform-level account). */
  schoolName: string | null;
  /** Trigger label — defaults to «حذف»; suspended rows pass «حذف نهائي». */
  label?: string;
}

export function UserDeleteButton({
  userId,
  userName,
  userEmail,
  roleLabel,
  schoolName,
  label,
}: UserDeleteButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const triggerLabel = label ?? "حذف";

  async function handleDelete() {
    setPending(true);
    const result = await deleteUserAccountAction(userId);
    setPending(false);
    setOpen(false);
    toast({
      title: result.ok ? "تم حذف الحساب" : "تعذر حذف الحساب",
      description: result.message,
      variant: result.ok ? "default" : "destructive",
    });
    if (result.ok) {
      router.refresh();
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-auto gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive"
          aria-label={`${triggerLabel} لحساب ${userName}`}
        >
          <UserX className="size-3.5" aria-hidden="true" />
          {triggerLabel}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>تأكيد الحذف النهائي للحساب</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-start">
              <p className="font-bold text-destructive">
                هذا حذف نهائي — وليس إيقافًا أو تعليقًا. سيُزال الحساب التالي
                نهائيًا من سجلات المستخدمين في المنصة:
              </p>
              <div className="rounded-xl border bg-muted/40 p-3.5 text-sm">
                <p className="font-bold text-foreground">{userName}</p>
                <p className="mt-1 text-xs text-muted-foreground" dir="ltr">
                  {userEmail}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  الدور: <span className="font-bold">{roleLabel}</span>
                  {" — "}
                  المدرسة:{" "}
                  <span className="font-bold">
                    {schoolName ?? "المنصة (بدون مدرسة)"}
                  </span>
                </p>
              </div>
              <ul className="list-disc space-y-1 pe-5 text-xs leading-relaxed text-muted-foreground">
                <li>
                  سيُحذف الحساب نهائيًا من قاعدة البيانات ولن يظهر أبدًا
                  كموقوف أو غير نشط — لا يمكن التراجع.
                </li>
                <li>ستنتهي جميع جلسات الحساب النشطة فورًا ولا يمكن الدخول إليه مجددًا.</li>
                <li>
                  سيصبح البريد الإلكتروني <span className="font-bold" dir="ltr">{userEmail}</span>{" "}
                  متاحًا فورًا للتسجيل من جديد — الحساب الجديد سيكون هويةً
                  جديدة تمامًا ببيانات تسجيل جديدة، ولن يستعيد الحساب القديم.
                </li>
                <li>
                  السجلات المؤسسية (الشهادات القابلة للتحقق والكورسات وسجل
                  التدريب والتقييم) تُحفظ ولا تُحذف.
                </li>
              </ul>
              <p className="text-xs font-bold text-destructive">
                هل أنت متأكد من الحذف النهائي لهذا الحساب؟ لا يمكن التراجع بعد
                التأكيد.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>إلغاء</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            {pending ? "جارٍ الحذف النهائي…" : "تأكيد الحذف النهائي"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}