import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { currentSession } from "@/server/auth/current";
import { isLocale, loadMessages, negotiateLocale } from "./messages";

export const LOCALE_COOKIE = "dentalia_locale";

/** Signed in: the person's language and the clinic's time zone. Otherwise the cookie, then the browser. */
export default getRequestConfig(async () => {
  const session = await currentSession();
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale =
    session?.user.locale ??
    (isLocale(cookie) ? cookie : negotiateLocale((await headers()).get("accept-language")));
  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: session?.clinic.timezone ?? "Europe/Madrid",
    now: new Date(),
  };
});
