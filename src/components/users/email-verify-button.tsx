"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck } from "lucide-react";

import { verifyUserEmailAction } from "@/app/actions/users";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

/* ------------------------------------------------------------------ */
/* "توثيق البريد الآن" — one-click confirmation for accounts created    */
/* before the immediate-activation policy (emailVerifiedAt null, the    */
/* old "بانتظار التأكيد" chip). Presentation only: the server action    */
/* re-validates the actor role, the school scope and the SUPER_ADMIN    */
/* protection; the chip flips to "بريد موثّق" after revalidation.       */
/* ------------------------------------------------------------------ */

interface EmailVerifyButtonProps {
  userId: string;
  userName: string;
}

export function EmailVerifyButton({ userId, userName }: EmailVerifyButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = React.useState(false);

  async function handleVerify() {
    setPending(true);
    const result = await verifyUserEmailAction(userId);
    setPending(false);
    toast({
      title: result.ok ? "تم توثيق البريد" : "تعذر توثيق البريد",
      description: result.message,
      variant: result.ok ? "default" : "destructive",
    });
    router.refresh();
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleVerify}
      disabled={pending}
      className="mt-2"
      aria-label={`توثيق بريد حساب ${userName}`}
    >
      <BadgeCheck className="size-3.5" aria-hidden="true" />
      {pending ? "جارٍ التوثيق…" : "توثيق البريد الآن"}
    </Button>
  );
}