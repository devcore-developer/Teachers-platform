"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { UserRoundCheck } from "lucide-react";

import { restoreSuspendedUserAction } from "@/app/actions/users";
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
/* Suspended-account restore trigger (user directory). Presentation     */
/* only — the server re-enforces the full authorization contract in     */
/* restoreSuspendedAccount → setAccountActive: exactly the SUPER_ADMIN  */
/* + SCHOOL_MANAGER actor set, self-ban, SUPER_ADMIN-row protection     */
/* and the school fence. A hidden button is convenience, never the      */
/* security boundary.                                                   */
/*                                                                      */
/* The restore re-uses the platform's EXISTING activation logic: the    */
/* same account row is flipped back to active — no new account, no ID   */
/* change, no profile/history reset, no new status value.               */
/* ------------------------------------------------------------------ */

interface UserRestoreButtonProps {
  userId: string;
  userName: string;
  userEmail: string;
}

export function UserRestoreButton({
  userId,
  userName,
  userEmail,
}: UserRestoreButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  async function handleRestore() {
    setPending(true);
    const result = await restoreSuspendedUserAction(userId);
    setPending(false);
    setOpen(false);
    toast({
      title: result.ok ? "تم استرجاع الحساب" : "تعذر استرجاع الحساب",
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
          className="h-auto gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-brand-600 transition-colors hover:bg-brand-50 hover:text-brand-700"
          aria-label={`استرجاع حساب ${userName}`}
        >
          <UserRoundCheck className="size-3.5" aria-hidden="true" />
          استرجاع الحساب
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>تأكيد استرجاع الحساب الموقوف</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-start">
              <p className="font-bold text-foreground">
                سيُعاد الحساب التالي إلى حالة النشاط الطبيعية — هذه ليست
                عملية إنشاء حساب جديد:
              </p>
              <div className="rounded-xl border bg-muted/40 p-3.5 text-sm">
                <p className="font-bold text-foreground">{userName}</p>
                <p className="mt-1 text-xs text-muted-foreground" dir="ltr">
                  {userEmail}
                </p>
              </div>
              <ul className="list-disc space-y-1 pe-5 text-xs leading-relaxed text-muted-foreground">
                <li>
                  نفس الحساب بنفس المُعرّف — لا يُنشأ حساب جديد ولا يتغير
                  بريد الحساب ولا أي بيان من بياناته.
                </li>
                <li>
                  سجل الحساب وتاريخه (الشهادات والكورسات والتقييم
                  والإسنادات) يبقى كما هو دون أي تعديل.
                </li>
                <li>
                  سيتمكن صاحب الحساب من الدخول فورًا بنفس البريد وكلمة
                  المرور الحالية — وفق قواعد الدخول المعتادة للمنصة.
                </li>
                <li>
                  سيظهر الحساب مباشرةً ضمن المستخدمين النشطين في هذا
                  الدليل وسيختفي من قائمة الحسابات الموقوفة.
                </li>
              </ul>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>إلغاء</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              void handleRestore();
            }}
          >
            {pending ? "جارٍ الاسترجاع…" : "تأكيد الاسترجاع"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}