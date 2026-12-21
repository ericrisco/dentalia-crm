"use client";

import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ActionButton, ActionForm, SubmitButton, TextareaField } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { approveAction, rejectAction } from "./actions";

export function DecideDraft({ id, body }: { id: string; body?: string }) {
  const t = useTranslations("drafts");
  const reject = (
    <ActionButton action={rejectAction.bind(null, id)} variant="ghost" success={t("rejected")}>
      {t("reject")}
    </ActionButton>
  );
  if (body !== undefined) {
    return (
      <div className="space-y-2">
        <ActionForm action={approveAction.bind(null, id)} success={t("messageApproved")}>
          <TextareaField name="body" label={t("messageText")} defaultValue={body} rows={5} maxLength={1500} />
          <SubmitButton>{t("approveMessage")}</SubmitButton>
        </ActionForm>
        {reject}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <ActionButton action={approveAction.bind(null, id)} variant="primary" success={t("approved")}>
        {t("approve")}
      </ActionButton>
      {reject}
    </div>
  );
}

/** An approved message leaves from the person's own phone or mailbox. The app sends nothing. */
export function SendYourself({
  channel,
  body,
  phone,
  email,
}: {
  channel: string;
  body: string;
  phone: string | null;
  email: string | null;
}) {
  const t = useTranslations("drafts");
  const c = useTranslations("common");
  const toast = useToast();
  const digits = phone?.replace(/\D/g, "");
  const number = digits && digits.length === 9 ? `34${digits}` : digits;
  const href =
    channel === "whatsapp" && number
      ? `https://wa.me/${number}?text=${encodeURIComponent(body)}`
      : channel === "email" && email
        ? `mailto:${email}?body=${encodeURIComponent(body)}`
        : channel === "sms" && phone
          ? `sms:${phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`
          : null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        onClick={() => void navigator.clipboard.writeText(body).then(() => toast(c("copied")))}
      >
        <Copy aria-hidden /> {c("copy")}
      </Button>
      {href ? (
        <Button asChild size="sm">
          <a href={href} target="_blank" rel="noreferrer">
            {t("openChannel")}
          </a>
        </Button>
      ) : null}
    </div>
  );
}
