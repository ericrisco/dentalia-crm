import nodemailer, { type Transporter } from "nodemailer";
import { createTranslator } from "next-intl";
import { type Locale } from "@/lib/domain";
import { loadMessages } from "@/i18n/messages";
import { env } from "./env";

let transport: Transporter | undefined;

interface Mail {
  to: string;
  template: "passwordReset" | "invitation";
  locale: Locale;
  params: { name: string; url: string; clinic?: string; inviter?: string };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Transactional email to staff only. v1 never writes to patients. */
export async function sendMail({ to, template, locale, params }: Mail) {
  const messages = await loadMessages(locale);
  const translate = createTranslator({ locale, messages, namespace: `mail.${template}` });
  const values = { name: params.name, clinic: params.clinic ?? "", inviter: params.inviter ?? "" };
  const lines = {
    greeting: translate("greeting", values),
    body: translate("body", values),
    action: translate("action"),
    footer: translate("footer"),
  };
  transport ??= nodemailer.createTransport(env().SMTP_URL);
  await transport.sendMail({
    from: env().MAIL_FROM,
    to,
    subject: translate("subject", values),
    text: `${lines.greeting}\n\n${lines.body}\n\n${lines.action}: ${params.url}\n\n${lines.footer}`,
    html: `<div style="font:16px/1.5 sans-serif;color:#14252b;max-width:520px">
<p>${escapeHtml(lines.greeting)}</p><p>${escapeHtml(lines.body)}</p>
<p><a href="${escapeHtml(params.url)}" style="display:inline-block;background:#143c46;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${escapeHtml(lines.action)}</a></p>
<p style="color:#51646a;font-size:14px">${escapeHtml(lines.footer)}</p></div>`,
  });
}
