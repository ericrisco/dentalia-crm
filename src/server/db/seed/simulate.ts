import { and, desc, eq, inArray, lte } from "drizzle-orm";
import {
  type AppointmentType,
  type Channel,
  type LeadInterest,
  type PlanLostReason,
  type RecallType,
} from "@/lib/domain";
import { surfacesOf } from "@/lib/fdi";
import {
  addDays,
  addMonths,
  type Day,
  dayOf,
  daysBetween,
  today,
  wallClockToInstant,
  weekday,
} from "@/lib/time";
import { normalizePhone } from "@/lib/contact";
import { hashPassword } from "@/server/auth/password";
import { type Actor, type Clinic, type Ctx, noRequest, userActor } from "@/server/context";
import { keyedHash, randomToken } from "@/server/crypto";
import { type Database, t } from "@/server/db";
import { AppError } from "@/server/errors";
import { bookAppointment, setAppointmentStatus } from "@/server/modules/agenda";
import { approveDraft, proposeDraft } from "@/server/modules/drafts";
import { convertLead, createLead, logContact, moveLead } from "@/server/modules/leads";
import { recordConsent } from "@/server/modules/patients";
import {
  acceptPlan,
  addAlternative,
  addFinancing,
  createPlan,
  getPlan,
  movePlan,
  presentPlan,
  recordPayment,
  saveLine,
  savePhase,
  schedulePerPhase,
  setFinancingStatus,
  setLineDone,
} from "@/server/modules/plans";
import { completeTask } from "@/server/modules/tasks";
import { addNote } from "@/server/modules/timeline";
import { agentPermissions } from "@/server/modules/tokens";
import * as data from "./data";
import { random } from "./random";

const HISTORY_DAYS = 200;
const ZONE = "Europe/Madrid";

type StaffKey = "javier" | "ana" | "marta" | "rocio" | "elena" | "laura" | "tomas" | "ines" | "pilar";
/** Each professional works in one room, so an occupied professional means an occupied room. */
const ROOM_OF = { javier: 0, laura: 1, tomas: 2, elena: 3 } as const;
type Professional = keyof typeof ROOM_OF;

interface PlanIdea {
  title: string;
  dentist: "javier" | "elena" | "tomas";
  phases: { name: string; lines: { code: string; tooth?: number; surfaces?: number; quantity?: number }[] }[];
  alternative?: { title: string; lines: { code: string; tooth?: number; quantity?: number }[] };
  discount?: number;
}

/**
 * Lives through the clinic's last months in order, calling the same services the app uses. That way every
 * lead, quote, visit and payment has its history, its audit rows and its effect on the KPIs, all consistent.
 */
export async function simulate(db: Database, realNow: Date, seed = 20_261) {
  const r = random(seed);
  const now = realNow;
  const todayIs = today(ZONE, now);
  const start = addDays(todayIs, -HISTORY_DAYS);
  const at = (day: Day, hour: number, minute = 0) =>
    wallClockToInstant(day, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, ZONE)!;
  const isWorkday = (day: Day) => weekday(day) <= 5;
  const nextWorkday = (day: Day): Day => (isWorkday(day) ? day : nextWorkday(addDays(day, 1)));

  // ─── clinic, staff and catalogue
  const opened = at(addDays(start, -1), 8);
  const [clinic] = await db
    .insert(t.clinics)
    .values({ ...data.CLINIC, timezone: ZONE, createdAt: opened })
    .returning();
  if (!clinic) throw new Error("The clinic was not created");
  const clinicId = clinic.id;
  const passwordHash = await hashPassword(data.DEMO_PASSWORD);
  const actors = {} as Record<StaffKey, Actor & { userId: string }>;
  for (const person of data.STAFF) {
    const [user] = await db
      .insert(t.users)
      .values({
        clinicId,
        name: person.name,
        email: person.email,
        licenceNumber: person.licenceNumber,
        passwordHash,
        createdAt: opened,
      })
      .returning();
    await db.insert(t.userRoles).values(person.roles.map((role) => ({ clinicId, userId: user!.id, role })));
    actors[person.key as StaffKey] = userActor({
      id: user!.id,
      name: user!.name,
      roles: person.roles,
    }) as Actor & { userId: string };
  }
  const ctx = (who: StaffKey, when: Date): Ctx => ({
    db,
    clinic: clinic as Clinic,
    actor: actors[who],
    request: noRequest(),
    now: () => when,
  });
  const chairs = await db
    .insert(t.chairs)
    .values(data.CHAIRS.map((name, index) => ({ clinicId, name, position: index + 1 })))
    .returning();
  const procedures = await db
    .insert(t.procedures)
    .values(
      data.PROCEDURES.map((p) => ({
        clinicId,
        code: p.code,
        nameEs: p.es,
        nameEn: p.en,
        specialty: p.specialty,
        unit: p.unit,
        durationMinutes: p.minutes,
        sessions: p.sessions ?? 1,
        hygienistAllowed: p.hygienist ?? false,
        labRequired: p.lab ?? false,
        vatRegime: p.taxed ? ("standard_21" as const) : ("exempt_health" as const),
        recallType: p.recall?.[0],
        recallMonths: p.recall?.[1],
      })),
    )
    .returning();
  const byCode = new Map(procedures.map((p) => [p.code, p]));
  const insurers = await db
    .insert(t.insurers)
    .values([
      { clinicId, name: "Mutua Levante", planName: "Dental Básico" },
      { clinicId, name: "Sanimar", planName: "Dental Plus" },
    ])
    .returning();
  const validFrom = `${Number(start.slice(0, 4)) - 1}-01-01`;
  const lists = await db
    .insert(t.priceLists)
    .values([
      { clinicId, name: "Tarifa privada", validFrom },
      { clinicId, name: "Mutua Levante", insurerId: insurers[0]!.id, validFrom },
      { clinicId, name: "Sanimar Plus", insurerId: insurers[1]!.id, validFrom },
    ])
    .returning();
  await db.insert(t.priceListItems).values(
    data.PROCEDURES.flatMap((p) => {
      const procedureId = byCode.get(p.code)!.id;
      return lists.map((list, index) => {
        const euros = index === 0 ? p.price : index === 1 ? p.insured : Math.round(p.insured * 1.05);
        return {
          clinicId,
          priceListId: list.id,
          procedureId,
          priceCents: euros * 100,
          included: index > 0 && euros === 0,
        };
      });
    }),
  );
  for (const cadence of data.CADENCES) {
    const [template] = await db
      .insert(t.cadenceTemplates)
      .values({ clinicId, trigger: cadence.trigger })
      .returning();
    await db.insert(t.cadenceSteps).values(
      cadence.steps.map(([offsetDays, channel, title, assigneeRole]) => ({
        clinicId,
        templateId: template!.id,
        offsetDays,
        channel,
        title,
        assigneeRole,
      })),
    );
  }
  const months = Array.from({ length: 7 }, (_, i) => addMonths(`${todayIs.slice(0, 7)}-01`, -i));
  await db.insert(t.marketingSpend).values(
    months.flatMap((month) => [
      { clinicId, month, source: "google_ads" as const, amountCents: r.int(38, 52) * 1000 },
      { clinicId, month, source: "meta_form" as const, amountCents: r.int(20, 32) * 1000 },
      { clinicId, month, source: "doctoralia" as const, amountCents: 12_900 },
    ]),
  );

  // ─── people
  let phone = 100;
  const usedNames = new Set<string>();
  const person = () => {
    let name: { firstName: string; lastName: string };
    do
      name = {
        firstName: r.pick(data.FIRST_NAMES),
        lastName: `${r.pick(data.LAST_NAMES)} ${r.pick(data.LAST_NAMES)}`,
      };
    while (usedNames.has(name.firstName + name.lastName) || new Set(name.lastName.split(" ")).size < 2);
    usedNames.add(name.firstName + name.lastName);
    const number = String(++phone).padStart(6, "0");
    const plain = `${name.firstName}.${name.lastName.split(" ")[0]}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    return {
      ...name,
      phone: `600 ${number.slice(0, 3)} ${number.slice(3)}`,
      email: `${plain}${phone}@example.com`,
    };
  };

  /** Patients from before the clinic used the CRM, with their past visits and check-up schedules. */
  const veterans = Array.from({ length: 84 }, () => {
    const who = person();
    return { ...who, months: r.int(1, 20), childOf: r.chance(0.1) };
  });
  const insertedPatients = await db
    .insert(t.patients)
    .values(
      veterans.map((v, i) => ({
        clinicId,
        firstName: v.firstName,
        lastName: v.lastName,
        phone: v.phone,
        phoneNormalized: normalizePhone(v.phone),
        email: r.chance(0.85) ? v.email : null,
        birthDate: `${v.childOf ? r.int(2012, 2019) : r.int(1945, 2002)}-${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}`,
        address: `${r.pick(data.STREETS)}, ${r.int(1, 90)}`,
        city: "Valencia",
        postalCode: `460${r.int(10, 26)}`,
        source: r.weighted(data.SOURCE_WEIGHTS)[0],
        preferredChannel: r.pick(["phone", "whatsapp", "whatsapp", "email"] as const),
        preferredLocale: r.chance(0.06) ? ("en" as const) : ("es-ES" as const),
        insurerId: r.chance(0.22) ? r.pick(insurers).id : null,
        tags: r.chance(0.3) ? [r.pick(data.TAGS)] : [],
        safetyAlert: r.chance(0.08) ? r.pick(data.SAFETY_ALERTS) : null,
        noShowCount: r.chance(0.12) ? r.int(1, 3) : 0,
        status: v.months > 14 && r.chance(0.5) ? ("lapsed" as const) : ("active" as const),
        pmsSystem: "Gestor anterior",
        pmsPatientId: `H-${1000 + i}`,
        createdAt: at(addMonths(start, -r.int(2, 30)), 10),
        createdBy: actors.rocio.userId,
      })),
    )
    .returning();
  // ─── clock: events run in order of time, each one may schedule more
  type Event = { when: Date; order: number; run: (when: Date) => Promise<void> };
  const queue: Event[] = [];
  let order = 0;
  const later = (when: Date, run: Event["run"]) => {
    if (when <= now) queue.push({ when, order: order++, run });
  };

  // ─── agenda: first free slot per professional
  const busy = new Map<string, [number, number][]>();
  const worksOn = (who: Professional, day: Day) =>
    isWorkday(day) && (who !== "tomas" || weekday(day) === 2 || weekday(day) === 4);
  function reserve(
    who: Professional,
    from: Day,
    minutes: number,
    limit = 25,
  ): { day: Day; time: string } | null {
    for (let d = 0; d < limit; d++) {
      const day = addDays(from, d);
      if (!worksOn(who, day)) continue;
      const key = `${who}:${day}`;
      const taken = busy.get(key) ?? [];
      const startAt = r.pick([540, 570, 600, 660, 720, 960, 990, 1020, 1080]);
      const tries = [...range(startAt, 1200 - minutes, 15), ...range(540, startAt, 15)];
      const slot = tries.find(
        (m) =>
          (m + minutes <= 840 || m >= 960) &&
          m + minutes <= 1200 &&
          taken.every(([a, b]) => m >= b || m + minutes <= a),
      );
      if (slot === undefined) continue;
      busy.set(key, [...taken, [slot, slot + minutes]]);
      return {
        day,
        time: `${String(Math.floor(slot / 60)).padStart(2, "0")}:${String(slot % 60).padStart(2, "0")}`,
      };
    }
    return null;
  }
  // The last visit and next check-up of the patients from before.
  for (const [i, patient] of insertedPatients.entries()) {
    const v = veterans[i]!;
    if (v.childOf && i > 0)
      await db
        .update(t.patients)
        .set({ guarantorPatientId: insertedPatients[i - 1]!.id })
        .where(eq(t.patients.id, patient.id));
    const wanted = addMonths(todayIs, -v.months);
    const slot = reserve(
      "laura",
      nextWorkday(wanted < addDays(todayIs, -20) ? wanted : addDays(todayIs, -20)),
      40,
    )!;
    const lastDay = slot.day;
    const startsAt = wallClockToInstant(slot.day, slot.time, ZONE)!;
    const bookedAt = at(addDays(lastDay, -12), 11);
    await db.insert(t.appointments).values({
      clinicId,
      patientId: patient.id,
      chairId: chairs[ROOM_OF.laura]!.id,
      professionalId: actors.laura.userId,
      procedureId: byCode.get("PREV-01")!.id,
      type: "recall",
      status: "attended",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 40 * 60_000),
      bookedAt,
      createdBy: actors.rocio.userId,
      createdAt: bookedAt,
    });
    const type: RecallType = v.childOf
      ? "child_checkup"
      : r.weighted([
          ["hygiene", 7],
          ["perio_maintenance", 2],
          ["implant_review", 1],
        ] as [RecallType, number][])[0];
    const interval = type === "perio_maintenance" ? 4 : type === "implant_review" ? 12 : 6;
    await db
      .insert(t.recallSchedules)
      .values({
        clinicId,
        patientId: patient.id,
        type,
        intervalMonths: interval,
        dueOn: addMonths(lastDay, interval),
        lastVisitOn: lastDay,
      })
      .onConflictDoNothing();
  }

  interface VisitOptions {
    who: Professional;
    from: Day;
    minutes: number;
    type: AppointmentType;
    patientId?: string;
    leadId?: string;
    planId?: string;
    code?: string;
    show?: number;
    onAttended?: (when: Date) => Promise<void>;
    onMissed?: (when: Date) => Promise<void>;
  }
  async function visit(when: Date, o: VisitOptions) {
    const slot = reserve(o.who, o.from, o.minutes);
    if (!slot) return null;
    const { appointment } = await bookAppointment(ctx("rocio", when), {
      patientId: o.patientId,
      leadId: o.leadId,
      planId: o.planId,
      procedureId: o.code ? byCode.get(o.code)!.id : null,
      type: o.type,
      chairId: chairs[ROOM_OF[o.who]]!.id,
      professionalId: actors[o.who].userId,
      day: slot.day,
      time: slot.time,
      durationMinutes: o.minutes,
    });
    const status = (at: Date, next: string, then?: (when: Date) => Promise<void>) =>
      later(at, async (moment) => {
        await setAppointmentStatus(ctx("rocio", moment), appointment.id, next);
        await then?.(moment);
      });
    const dayBefore = new Date(appointment.startsAt.getTime() - 26 * 3_600_000);
    if (r.chance(0.72)) status(dayBefore > when ? dayBefore : new Date(when.getTime() + 60_000), "confirmed");
    const fate = r.next();
    const show = o.show ?? 0.92;
    if (fate < show) status(new Date(appointment.startsAt.getTime() + 5 * 60_000), "attended", o.onAttended);
    else if (fate < show + (1 - show) * 0.65)
      status(new Date(appointment.startsAt.getTime() + 25 * 60_000), "no_show", o.onMissed);
    else status(new Date(appointment.startsAt.getTime() - 5 * 3_600_000), "late_cancelled", o.onMissed);
    return slot;
  }

  // ─── quotes
  const molar = () => r.pick([16, 26, 36, 46, 37, 47]);
  const front = () => r.pick([11, 21, 12, 22]);
  function idea(interest: LeadInterest): PlanIdea {
    const tooth = molar();
    switch (interest) {
      case "implants":
        return r.chance(0.14)
          ? {
              title: "Rehabilitación superior sobre implantes",
              dentist: "tomas",
              phases: [
                { name: "Estudio", lines: [{ code: "DIAG-03" }] },
                { name: "Cirugía", lines: [16, 14, 24, 26].map((n) => ({ code: "IMPL-01", tooth: n })) },
                { name: "Prótesis", lines: [{ code: "PROT-03" }] },
              ],
              discount: 5,
            }
          : {
              title: `Implante y corona en ${tooth}`,
              dentist: "tomas",
              phases: [
                {
                  name: "Cirugía",
                  lines: [
                    { code: "DIAG-03" },
                    { code: "IMPL-01", tooth },
                    ...(r.chance(0.35) ? [{ code: "CIR-03", tooth }] : []),
                  ],
                },
                { name: "Prótesis", lines: [{ code: "IMPL-02", tooth }] },
              ],
              alternative: r.chance(0.5)
                ? {
                    title: "Puente de circonio",
                    lines: [tooth - 1, tooth, tooth + 1].map((n) => ({ code: "PROT-01", tooth: n })),
                  }
                : undefined,
            };
      case "orthodontics":
        return {
          title: "Ortodoncia completa",
          dentist: "elena",
          phases: [
            { name: "Estudio", lines: [{ code: "ORTO-01" }] },
            { name: "Tratamiento", lines: [{ code: "ORTO-03" }] },
            { name: "Retención", lines: [{ code: "ORTO-04", quantity: 2 }] },
          ],
          alternative: {
            title: "Brackets metálicos",
            lines: [{ code: "ORTO-01" }, { code: "ORTO-02" }, { code: "ORTO-04", quantity: 2 }],
          },
          discount: r.chance(0.3) ? 10 : 0,
        };
      case "aesthetics":
        return r.chance(0.55)
          ? {
              title: "Blanqueamiento dental",
              dentist: "elena",
              phases: [{ name: "1", lines: [{ code: "ESTE-01" }] }],
            }
          : {
              title: "Carillas en los dientes anteriores",
              dentist: "elena",
              phases: [{ name: "1", lines: [11, 21, 12, 22].map((n) => ({ code: "ESTE-02", tooth: n })) }],
            };
      case "children":
        return {
          title: "Tratamiento de caries infantil",
          dentist: "elena",
          phases: [
            {
              name: "1",
              lines: [
                { code: "PREV-02" },
                { code: "INFA-02", tooth: r.pick([55, 65, 75, 85]) },
                { code: "REST-01", tooth: r.pick([54, 64, 74, 84]), surfaces: 1 },
              ],
            },
          ],
        };
      case "emergency":
        return {
          title: `Endodoncia y corona en ${tooth}`,
          dentist: "javier",
          phases: [
            { name: "Urgente", lines: [{ code: "ENDO-02", tooth }] },
            { name: "Reconstrucción", lines: [{ code: "PROT-01", tooth }] },
          ],
        };
      default:
        return r.weighted<PlanIdea>([
          [
            {
              title: "Limpieza y empastes",
              dentist: "javier",
              phases: [
                {
                  name: "1",
                  lines: [
                    { code: "PREV-01" },
                    { code: "REST-01", tooth, surfaces: 2 },
                    ...(r.chance(0.5) ? [{ code: "REST-01", tooth: front(), surfaces: 1 }] : []),
                  ],
                },
              ],
            },
            5,
          ],
          [
            {
              title: "Tratamiento periodontal",
              dentist: "javier",
              phases: [
                { name: "Raspado", lines: [{ code: "PERI-01", quantity: 4 }] },
                { name: "Mantenimiento", lines: [{ code: "PERI-02" }] },
              ],
            },
            3,
          ],
          [
            {
              title: "Extracción de cordales",
              dentist: "tomas",
              phases: [
                {
                  name: "1",
                  lines: [
                    { code: "CIR-02", tooth: 38 },
                    { code: "CIR-02", tooth: 48 },
                  ],
                },
              ],
            },
            2,
          ],
          [
            {
              title: `Corona en ${tooth} y férula`,
              dentist: "javier",
              phases: [{ name: "1", lines: [{ code: "PROT-01", tooth }, { code: "PROT-04" }] }],
            },
            2,
          ],
        ])[0];
    }
  }

  async function startPlan(
    when: Date,
    patientId: string,
    interest: LeadInterest,
    forced?: { fate: "reject"; reason: PlanLostReason },
  ) {
    const plan = idea(interest);
    const dentist = ctx(plan.dentist, when);
    const [patient] = await db.select().from(t.patients).where(eq(t.patients.id, patientId));
    const listId = patient?.insurerId
      ? lists.find((l) => l.insurerId === patient.insurerId)!.id
      : lists[0]!.id;
    const created = await createPlan(ctx("javier", when), {
      patientId,
      title: plan.title,
      dentistId: actors[plan.dentist].userId,
      presenterId: actors.marta.userId,
    });
    const load = async (c: Ctx) => (await getPlan(c, created.id)).version;
    const main = (await load(dentist)).alternatives[0]!;
    const add = (phaseId: string, line: PlanIdea["phases"][number]["lines"][number]) =>
      saveLine(dentist, created.id, null, {
        phaseId,
        procedureId: byCode.get(line.code)!.id,
        priceListId: listId,
        tooth: line.tooth ?? null,
        surfaces: line.surfaces ? surfacesOf(line.tooth!).slice(1, 1 + line.surfaces) : [],
        quantity: line.quantity ?? 1,
        discount: (plan.discount ?? 0) * 100,
      });
    for (const [index, phase] of plan.phases.entries()) {
      await savePhase(dentist, created.id, {
        alternativeId: main.id,
        phaseId: index === 0 ? main.phases[0]!.id : null,
        name: phase.name,
      });
      const phaseId = (await load(dentist)).alternatives[0]!.phases[index]!.id;
      for (const line of phase.lines) await add(phaseId, line);
    }
    if (plan.alternative) {
      const other = await addAlternative(dentist, created.id, plan.alternative.title);
      const phaseId = (await load(dentist)).alternatives.find((a) => a.id === other.id)!.phases[0]!.id;
      for (const line of plan.alternative.lines) await add(phaseId, line);
    }
    // Most quotes are presented the same day; some wait, and a few are still drafts.
    if (!forced && r.chance(0.06)) return;
    later(new Date(when.getTime() + (r.chance(0.7) ? 25 : 60 * 24 * r.int(1, 4)) * 60_000), (moment) =>
      present(moment, created.id, forced),
    );
  }

  async function present(when: Date, planId: string, forced?: { fate: "reject"; reason: PlanLostReason }) {
    const objection = r.chance(0.55)
      ? r.pick(["price", "timing", "decision_maker_absent", "fear", "competitor"] as const)
      : null;
    await presentPlan(ctx("marta", when), planId, {
      objection,
      decisionMakerPresent: objection !== "decision_maker_absent",
    });
    const total = (await getPlan(ctx("marta", when), planId)).plan.totalCents;
    const chance = total < 30_000 ? 0.85 : total < 150_000 ? 0.66 : total < 500_000 ? 0.48 : 0.34;
    const wait = (days: number) => new Date(when.getTime() + days * 86_400_000 + r.int(0, 5) * 3_600_000);
    const fate = r.next();
    if (forced)
      later(wait(6), (m) =>
        movePlan(ctx("marta", m), planId, {
          stage: "rejected",
          lostReason: forced.reason,
          lostNote: "La financiera no aprobó el importe completo.",
        }),
      );
    else if (fate < chance)
      later(total < 30_000 ? new Date(when.getTime() + 20 * 60_000) : wait(r.int(0, 21)), (m) =>
        accept(m, planId),
      );
    else if (fate < chance + (1 - chance) * 0.55)
      later(wait(r.int(5, 45)), (m) =>
        movePlan(ctx("marta", m), planId, {
          stage: "rejected",
          lostReason: objection ?? r.pick(["price", "price", "competitor", "timing", "moved_away"] as const),
        }),
      );
    else
      later(wait(r.int(3, 8)), async (m) => {
        await movePlan(ctx("marta", m), planId, { stage: "negotiation" });
        // Quotes nobody answers are closed once they are out of date.
        if (r.chance(0.85))
          later(wait(r.int(92, 100)), (x) => movePlan(ctx("marta", x), planId, { stage: "expired" }));
      });
  }

  async function accept(when: Date, planId: string) {
    const c = ctx("marta", when);
    const { version, patient, plan } = await getPlan(c, planId);
    if (version.status !== "presented") return;
    const alternative =
      version.alternatives.length > 1 && r.chance(0.3) ? version.alternatives[1]! : version.alternatives[0]!;
    const lines = alternative.phases.flatMap((p) => p.lines);
    const taken = lines.length > 2 && r.chance(0.18) ? lines.slice(0, -1) : lines;
    await acceptPlan(c, planId, {
      alternativeId: alternative.id,
      lineIds: taken.map((l) => l.id),
      evidence: r.pick([
        "signature_on_paper",
        "signature_on_paper",
        "checkbox_in_clinic",
        "email_reply",
      ] as const),
      channel: "in_person",
      signerName: `${patient.firstName} ${patient.lastName}`,
    });
    const accepted = (await getPlan(c, planId)).plan.acceptedCents ?? 0;
    if (accepted > 60_000) await schedulePerPhase(c, planId);
    if (accepted > 200_000 && r.chance(0.45)) {
      await addFinancing(c, planId, {
        lender: r.pick(["Crédito Marea", "Financiera Azahar"]),
        amount: accepted,
        termMonths: r.pick([12, 18, 24]),
        clinicFee: 450,
      });
      const { financing } = await getPlan(c, planId);
      later(new Date(when.getTime() + r.int(2, 9) * 86_400_000), (m) =>
        setFinancingStatus(ctx("marta", m), planId, financing[0]!.id, "approved"),
      );
    }
    // A share of patients say yes and leave without a next visit: the leak this product exists for.
    if (r.chance(0.86))
      await nextTreatment(
        when,
        planId,
        plan.patientId,
        nextWorkday(addDays(dayOf(when, ZONE), r.int(2, 14))),
      );
  }

  async function nextTreatment(when: Date, planId: string, patientId: string, from: Day) {
    const detail = await getPlan(ctx("javier", when), planId);
    const active = detail.versions.find((v) => v.status === "accepted");
    if (!active) return;
    const line = detail.version.alternatives
      .find((a) => a.isActive)
      ?.phases.flatMap((p) => p.lines)
      .find((l) => l.decision === "accepted" && !l.doneAt);
    if (!line)
      return void later(new Date(when.getTime() + 3_600_000), (m) =>
        movePlan(ctx("marta", m), planId, { stage: "finished" }),
      );
    const procedure = byCode.get(line.code)!;
    const who: Professional = procedure.hygienistAllowed
      ? "laura"
      : (data.STAFF.find((s) => actors[s.key as StaffKey].userId === detail.plan.dentistId)!
          .key as Professional);
    const again = async (m: Date, days: number) =>
      nextTreatment(m, planId, patientId, nextWorkday(addDays(dayOf(m, ZONE), days)));
    await visit(when, {
      who,
      from,
      minutes: procedure.durationMinutes,
      type: "treatment",
      patientId,
      planId,
      code: line.code,
      show: 0.94,
      onMissed: (m) => again(m, r.int(3, 12)),
      onAttended: async (m) => {
        const done = new Date(m.getTime() + procedure.durationMinutes * 60_000);
        await setLineDone(ctx(who, done), planId, line.id, true);
        if (line.totalCents > 0) {
          const paid = detail.financing.some((f) => f.status === "approved");
          await recordPayment(ctx("rocio", done), planId, {
            method: paid ? "financing" : r.pick(["card", "card", "bizum", "transfer"] as const),
            amount: line.totalCents,
            receivedOn: dayOf(done, ZONE),
          });
        }
        if (r.chance(0.25))
          await addNote(
            ctx(who, done),
            { patientId },
            { kind: "clinical", body: r.pick(data.CLINICAL_NOTES) },
          );
        await again(done, procedure.code === "IMPL-01" ? 90 : r.int(6, 18));
      },
    });
  }

  // ─── leads
  const INTERESTS: [LeadInterest, number][] = [
    ["checkup", 30],
    ["implants", 22],
    ["orthodontics", 16],
    ["aesthetics", 13],
    ["children", 7],
    ["second_opinion", 6],
    ["emergency", 6],
  ];
  async function lead(when: Date, options: { quiet?: boolean } = {}) {
    const who = person();
    const [source, , campaign] = r.weighted(data.SOURCE_WEIGHTS);
    const [interest] = r.weighted(INTERESTS);
    const created = await createLead(ctx("rocio", when), {
      name: `${who.firstName} ${who.lastName}`,
      phone: who.phone,
      email: r.chance(0.7) ? who.email : null,
      source,
      campaign,
      interest,
      message:
        ["web_form", "meta_form", "google_ads", "instagram"].includes(source) && r.chance(0.8)
          ? r.pick(data.MESSAGES[interest] ?? data.MESSAGES.other!)
          : null,
      ownerId: actors.rocio.userId,
      referrerPatientId: source === "referral" && r.chance(0.7) ? r.pick(insertedPatients).id : null,
      marketingConsent: r.chance(0.4),
    });
    if (options.quiet) return;
    const instant = source === "phone" || source === "walk_in";
    const minutes = instant
      ? 1
      : r.weighted([
          [r.int(3, 14), 48],
          [r.int(15, 70), 30],
          [r.int(90, 600), 15],
          [r.int(900, 2600), 7],
        ] as [number, number][])[0];
    later(new Date(when.getTime() + minutes * 60_000), async (moment) => {
      const channel: Channel = source === "walk_in" ? "in_person" : r.pick(["phone", "phone", "whatsapp"]);
      const reached = instant || r.chance(0.8);
      await logContact(ctx("rocio", moment), created.id, {
        channel,
        outcome: reached ? "reached" : "no_answer",
      });
      const fate = r.next();
      if (reached && fate < 0.68) return firstVisit(moment, created.id, interest);
      if (fate < 0.8)
        later(new Date(moment.getTime() + r.int(1, 3) * 86_400_000), async (m) => {
          await logContact(ctx("rocio", m), created.id, {
            channel: "phone",
            outcome: "reached",
            note: "Pide cita",
          });
          await firstVisit(m, created.id, interest);
        });
      else
        later(new Date(moment.getTime() + r.int(4, 18) * 86_400_000), (m) =>
          moveLead(ctx("rocio", m), created.id, {
            stage: "lost",
            lostReason: r.pick(["unreachable", "price", "competitor", "out_of_area"] as const),
          }),
        );
    });
  }

  async function firstVisit(when: Date, leadId: string, interest: LeadInterest) {
    const from = nextWorkday(
      addDays(
        dayOf(when, ZONE),
        interest === "emergency"
          ? 0
          : r.weighted([
              [1, 5],
              [2, 4],
              [4, 3],
              [8, 2],
            ] as [number, number][])[0],
      ),
    );
    const who: Professional =
      interest === "orthodontics" || interest === "aesthetics" || interest === "children"
        ? "elena"
        : "javier";
    const soon = daysBetween(dayOf(when, ZONE), from) <= 4;
    if (from === dayOf(when, ZONE)) return;
    await visit(when, {
      who,
      from,
      minutes: 45,
      type: "first_visit_free",
      leadId,
      // People booked far ahead come less often.
      show: soon ? 0.86 : 0.64,
      onMissed: async (m) => {
        const again = r.chance(0.4);
        later(new Date(m.getTime() + 2 * 86_400_000), async (x) => {
          if (again) await firstVisit(x, leadId, interest);
          else await moveLead(ctx("rocio", x), leadId, { stage: "lost", lostReason: "no_show" });
        });
      },
      onAttended: async (m) => {
        const done = new Date(m.getTime() + 40 * 60_000);
        const patient = await convertLead(ctx("rocio", done), leadId, {
          birthDate: `${interest === "children" ? r.int(2013, 2020) : r.int(1950, 2003)}-0${r.int(1, 9)}-1${r.int(0, 9)}`,
          insurerId: r.chance(0.15) ? r.pick(insurers).id : null,
          preferredChannel: r.pick(["phone", "whatsapp"] as const),
          tags: r.chance(0.2) ? [r.pick(data.TAGS)] : [],
        });
        await db.insert(t.recallSchedules).values({
          clinicId,
          patientId: patient.id,
          type: interest === "children" ? "child_checkup" : "hygiene",
          intervalMonths: 6,
          dueOn: addMonths(dayOf(done, ZONE), 6),
          lastVisitOn: dayOf(done, ZONE),
        });
        if (r.chance(0.35))
          await recordConsent(ctx("rocio", done), patient.id, {
            kind: r.pick(["marketing_email", "marketing_whatsapp"] as const),
            granted: true,
            wording: "Acepto recibir novedades y ofertas de la clínica. Puedo retirarlo cuando quiera.",
            channel: "in_person",
          });
        if (r.chance(0.3))
          await addNote(
            ctx("marta", done),
            { patientId: patient.id },
            { kind: "commercial", body: r.pick(data.COMMERCIAL_NOTES) },
          );
        if (r.chance(0.84)) await startPlan(done, patient.id, interest);
      },
    });
  }

  // ─── the calendar of the simulation
  // These patients stopped coming. The check-ups screen exists to win them back.
  const lapsed = new Set(insertedPatients.filter((p) => p.status === "lapsed").map((p) => p.id));
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const day = addDays(start, i);
    const amount = isWorkday(day)
      ? r.weighted([
          [0, 3],
          [1, 5],
          [2, 4],
        ] as [number, number][])[0]
      : r.chance(0.25)
        ? 1
        : 0;
    for (let k = 0; k < amount; k++) later(at(day, r.int(9, 20), r.int(0, 59)), (when) => lead(when));
    if (!isWorkday(day)) continue;
    // The hygienist's day: check-ups of existing patients who are due.
    later(at(day, 9, 30), async (when) => {
      const due = await db
        .select()
        .from(t.recallSchedules)
        .where(and(eq(t.recallSchedules.clinicId, clinicId), lte(t.recallSchedules.dueOn, addDays(day, 14))))
        .limit(80);
      for (const recall of due
        .filter((d) => !lapsed.has(d.patientId))
        .filter(() => r.chance(0.09))
        .slice(0, 2)) {
        const upcoming = await db.$count(
          t.appointments,
          and(
            eq(t.appointments.patientId, recall.patientId),
            inArray(t.appointments.status, ["booked", "confirmed"]),
          ),
        );
        if (upcoming === 0)
          await visit(when, {
            who: "laura",
            from: nextWorkday(addDays(day, r.int(1, 12))),
            minutes: 40,
            type: "recall",
            patientId: recall.patientId,
            code: recall.type === "perio_maintenance" ? "PERI-02" : "PREV-01",
            show: 0.93,
          });
      }
      if (r.chance(0.16))
        await startPlan(
          when,
          r.pick(insertedPatients).id,
          r.pick(["checkup", "checkup", "implants", "aesthetics"] as const),
        );
    });
    // Follow-up tasks get done by the end of the day. The last days leave some open, as in any clinic.
    later(at(day, 18, 30), async (when) => {
      const open = await db
        .select()
        .from(t.tasks)
        .where(and(eq(t.tasks.clinicId, clinicId), eq(t.tasks.status, "open"), lte(t.tasks.dueOn, day)));
      const age = daysBetween(day, todayIs);
      for (const task of open)
        if (age > 6 || r.chance(0.4))
          await completeTask(
            ctx(task.assigneeRole === "coordinator" ? "marta" : "rocio", when),
            task.id,
            r.pick(data.CALL_OUTCOMES),
          );
    });
  }
  const recent = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  // A few leads from the last hours that nobody has answered yet.
  for (const minutes of [6, 24, 95, 210]) later(recent(minutes), (when) => lead(when, { quiet: true }));
  // Financing refused is rare enough that chance might leave it out of the demo.
  later(at(nextWorkday(addDays(todayIs, -30)), 12), (when) =>
    startPlan(when, insertedPatients[3]!.id, "implants", { fate: "reject", reason: "financing_refused" }),
  );

  // The coming days: treatments and check-ups already booked, so the agenda looks like a working week.
  const pool = insertedPatients.filter((p) => p.status === "active");
  const codes = {
    laura: ["PREV-01"],
    tomas: ["CIR-02"],
    elena: ["ORTO-01"],
    javier: ["REST-01", "ENDO-01", "DIAG-01"],
  };
  for (let d = 0; d <= 9; d++) {
    const day = addDays(todayIs, d);
    for (const who of ["laura", "javier", "elena", "tomas"] as const) {
      if (!worksOn(who, day)) continue;
      const wanted = d === 0 ? r.int(3, 5) : Math.max(1, 5 - Math.floor(d / 2));
      for (let k = 0; k < wanted; k++) {
        const patient = pool[(d * 13 + k * 5 + ROOM_OF[who] * 17) % pool.length]!;
        later(at(nextWorkday(addDays(todayIs, -r.int(3, 15))), r.int(9, 19), r.int(0, 59)), async (when) => {
          const procedure = byCode.get(r.pick(codes[who]))!;
          const slot = reserve(who, day, procedure.durationMinutes, 1);
          if (!slot) return;
          const { appointment } = await bookAppointment(ctx("rocio", when), {
            patientId: patient.id,
            chairId: chairs[ROOM_OF[who]]!.id,
            professionalId: actors[who].userId,
            procedureId: procedure.id,
            type: who === "laura" ? "recall" : "treatment",
            day: slot.day,
            time: slot.time,
            durationMinutes: procedure.durationMinutes,
          });
          const status = (moment: Date, next: string) =>
            later(moment, async (m) => {
              await setAppointmentStatus(ctx("rocio", m), appointment.id, next);
            });
          if (r.chance(d <= 1 ? 0.75 : 0.35)) status(new Date(when.getTime() + 86_400_000), "confirmed");
          status(appointment.startsAt, r.chance(0.93) ? "attended" : "no_show");
        });
      }
    }
  }

  // An AI agent with proposals waiting for a person.
  const [token] = await db
    .insert(t.apiTokens)
    .values({
      clinicId,
      userId: actors.ana.userId,
      name: data.AGENT.name,
      prefix: "dcrm_demo0",
      tokenHash: keyedHash("api-token", randomToken()),
      scopes: data.AGENT.scopes,
      expiresAt: new Date(now.getTime() + 80 * 86_400_000),
      lastUsedAt: recent(40),
      createdAt: new Date(now.getTime() - 10 * 86_400_000),
    })
    .returning();
  const agent = (when: Date): Ctx => ({
    ...ctx("ana", when),
    actor: {
      ...actors.ana,
      type: "agent",
      permissions: agentPermissions(data.AGENT.scopes, actors.ana.permissions),
      token: { id: token!.id, name: token!.name, scopes: data.AGENT.scopes },
    },
  });
  const undecided = () =>
    db
      .select()
      .from(t.treatmentPlans)
      .where(and(eq(t.treatmentPlans.clinicId, clinicId), eq(t.treatmentPlans.stage, "negotiation")))
      .orderBy(desc(t.treatmentPlans.totalCents))
      .limit(3);
  later(recent(1500), async (when) => {
    const plan = (await undecided())[2];
    if (!plan) return;
    const draft = await proposeDraft(agent(when), "message", "Seguimiento del día 7 según la cadencia.", {
      channel: "email",
      patientId: plan.patientId,
      body: "Hola. Te escribimos de Clínica Dental Brisamar por si te ha quedado alguna duda sobre el presupuesto. Podemos empezar por una sola fase si te resulta más cómodo.",
    });
    later(new Date(when.getTime() + 3_600_000), (m) => approveDraft(ctx("marta", m), draft.id));
  });
  later(recent(41), async (when) => {
    const [waiting] = await db
      .select()
      .from(t.leads)
      .where(and(eq(t.leads.clinicId, clinicId), eq(t.leads.stage, "new")))
      .limit(1);
    if (waiting)
      await proposeDraft(agent(when), "message", "Lleva más de una hora sin respuesta.", {
        channel: "whatsapp",
        leadId: waiting.id,
        body: `Hola, ${waiting.name.split(" ")[0]}. Soy el asistente automático de Clínica Dental Brisamar. Gracias por escribirnos. ¿Qué día de esta semana te vendría bien una primera visita gratuita? Si lo prefieres, te llama una persona del equipo.`,
      });
  });
  later(recent(39), async (when) => {
    const [first, second] = await undecided();
    if (first)
      await proposeDraft(agent(when), "task", "Es el presupuesto abierto de mayor importe.", {
        title: "Llamar para resolver dudas de financiación",
        dueOn: nextWorkday(addDays(todayIs, 1)),
        assignee: "role:coordinator",
        planId: first.id,
        patientId: first.patientId,
      });
    if (second)
      await proposeDraft(agent(when), "stage_change", "El paciente comentó que se mudaba de ciudad.", {
        planId: second.id,
        move: { stage: "rejected", lostReason: "moved_away", lostNote: null },
      });
  });

  while (queue.length > 0) {
    queue.sort((a, b) => a.when.getTime() - b.when.getTime() || a.order - b.order);
    const event = queue.shift()!;
    try {
      await event.run(event.when);
    } catch (error) {
      // Two storylines can contradict each other (a lead lost while a visit was being booked). The rule wins.
      if (!(error instanceof AppError)) throw error;
    }
  }

  return clinic;
}

function range(from: number, to: number, step: number): number[] {
  const values: number[] = [];
  for (let n = from; n <= to; n += step) values.push(n);
  return values;
}
