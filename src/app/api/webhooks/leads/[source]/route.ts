import { requestInfo } from "@/server/auth/current";
import { database } from "@/server/db";
import { AppError } from "@/server/errors";
import { receiveWebhook } from "@/server/modules/intake";

const MAX_BYTES = 20_000;

/** Inbound leads from a website or an ad platform. See docs/webhooks.md for the signature. */
export async function POST(request: Request, { params }: RouteContext<"/api/webhooks/leads/[source]">) {
  const { source } = await params;
  const respond = (status: number, body: object) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES)
    return respond(413, { error: "too_large" });
  const body = await request.text();
  if (body.length > MAX_BYTES) return respond(413, { error: "too_large" });
  try {
    const { status, ...result } = await receiveWebhook(
      database(),
      {
        sourceId: source,
        signature: request.headers.get("x-dentalia-signature"),
        timestamp: request.headers.get("x-dentalia-timestamp"),
        body,
      },
      requestInfo(request.headers),
    );
    return respond(status, result);
  } catch (error) {
    if (error instanceof AppError && error.code === "too_many_attempts")
      return respond(429, { error: "rate_limited" });
    console.error("Webhook failed:", error instanceof Error ? error.name : "unknown");
    return respond(500, { error: "internal_error" });
  }
}
