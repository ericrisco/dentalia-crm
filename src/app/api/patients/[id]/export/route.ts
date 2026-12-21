import { exportPatient } from "@/server/modules/records";
import { download } from "@/server/route";

export async function GET(_request: Request, { params }: RouteContext<"/api/patients/[id]/export">) {
  const { id } = await params;
  return download(async (ctx) => ({
    name: `patient-${id}.json`,
    type: "application/json",
    body: JSON.stringify(await exportPatient(ctx, id), null, 2),
  }));
}
