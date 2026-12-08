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
/* ------------------------------------------------------------------ */

interface UserDeleteButtonProps {
  userId: string;
  userName: string;
  userEmail: string;
  /** Arabic role label of the target (resolved server-side). */
  roleLabel: string;
  /** Arabic school name of the target (null = platform-level account). */
  schoolName: string | null;
}

export function UserDeleteButton({
  userId,
  userName,
  userEmail,
  roleLabel,
  schoolName,
}: UserDeleteButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = React.useState(false);
  const [open, setOpen] = React.useState(false);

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
          aria-label={`حذف حساب ${userName}`}
        >
          <UserX className="size-3.5" aria-hidden="true" />
          حذف
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>تأكيد حذف الحساب</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-start">
              <p>
                أنت على وشك حذف الحساب التالي نهائيًا. راجع بياناته قبل
                التأكيد:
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
                <li>سيتم إنهاء جميع جلسات الحساب النشطة فورًا.</li>
                <li>لن يستطيع صاحب الحساب تسجيل الدخول مرة أخرى.</li>
                <li>
                  السجلات المؤسسية (الشهادات والكورسات وسجل التدريب) تبقى
                  محفوظة باسم صاحبها ولا تُحذف.
                </li>
              </ul>
              <p className="text-xs font-bold text-destructive">
                هل أنت متأكد من حذف هذا الحساب؟ لا يمكن التراجع من هذه
                الواجهة.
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
            {pending ? "جارٍ الحذف…" : "تأكيد الحذف"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}