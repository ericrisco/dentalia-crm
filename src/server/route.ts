import "server-only";
import { currentSession, requireCtx } from "./auth/current";
import { type Ctx } from "./context";
import { AppError } from "./errors";

/** Wraps a download route: 401 without a session, 403 or 404 from the service, never cached. */
export async function download(
  run: (ctx: Ctx) => Promise<{ name: string; type: "application/json" | "text/csv"; body: string }>,
): Promise<Response> {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (!(await currentSession())) return Response.json({ error: "unauthenticated" }, { status: 401, headers });
  try {
    const { name, type, body } = await run(await requireCtx());
    return new Response(body, {
      headers: {
        ...headers,
        "Content-Type": `${type}; charset=utf-8`,
        "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`,
      },
    });
  } catch (error) {
    if (error instanceof AppError)
      return Response.json(
        { error: error.code },
        { status: error.code === "forbidden" ? 403 : error.code === "not_found" ? 404 : 400, headers },
      );
    throw error;
  }
}
