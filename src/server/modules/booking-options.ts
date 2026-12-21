import { type Ctx } from "@/server/context";
import { listChairs, listProfessionals } from "./agenda";
import { listProcedures } from "./catalogue";

/** What the booking form needs to choose from. */
export async function bookingOptions(ctx: Ctx) {
  const [chairs, professionals, procedures] = await Promise.all([
    listChairs(ctx),
    listProfessionals(ctx),
    listProcedures(ctx, { activeOnly: true }),
  ]);
  return {
    chairs: chairs.map(({ id, name }) => ({ id, name })),
    professionals: professionals.map(({ id, name, roles }) => ({
      id,
      name,
      hygieneOnly: !roles.includes("dentist") && !roles.includes("external_dentist"),
    })),
    procedures: procedures.map(({ id, nameEn, nameEs, durationMinutes, hygienistAllowed }) => ({
      id,
      nameEn,
      nameEs,
      minutes: durationMinutes,
      hygienistAllowed,
    })),
  };
}
