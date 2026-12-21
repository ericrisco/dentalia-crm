/** Runs once when the server starts: a wrong setting should stop it here, not on someone's first login. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { env } = await import("@/server/env");
  const { APP_URL, TRUST_PROXY } = env();
  if (APP_URL.startsWith("https:") && TRUST_PROXY === "false")
    console.warn(
      "TRUST_PROXY is false, so the app cannot see who connects through your HTTPS proxy: the access log has no addresses and login limits are shared. See SECURITY.md.",
    );
}
