import { exportClinic } from "@/server/modules/records";
import { download } from "@/server/route";

export async function GET() {
  return download(async (ctx) => ({
    name: "dentalia-clinic.json",
    type: "application/json",
    body: JSON.stringify(await exportClinic(ctx)),
  }));
}
