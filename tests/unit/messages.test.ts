import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CANCEL_REASONS, DAY_PARTS, PLAN_LOST_REASONS } from "@/lib/domain";
import en from "@messages/en.json";
import es from "@messages/es-ES.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  return new Map(
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === "string" ? [[prefix + key, value]] : [...flatten(value, `${prefix}${key}.`)],
    ),
  );
}

/** Arguments of an ICU message, with their kind: `{name}`, `{count, plural, …}`. Branches are read too. */
function placeholders(message: string): string[] {
  const names = new Set<string>();
  const read = (elements: MessageFormatElement[]) => {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
      names.add(`${element.value}:${TYPE[element.type]}`);
      if ("options" in element) for (const option of Object.values(element.options)) read(option.value);
      if ("children" in element) read(element.children);
    }
  };
  read(parse(message));
  return [...names].sort();
}

const [english, spanish] = [flatten(en), flatten(es)];

/** What a program can check: structure. Whether a text reads well is for a person to say. */
describe("messages", () => {
  it("have the same keys in both languages", () => {
    expect([...spanish.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("use the same placeholders in both languages", () => {
    const different = [...english].filter(
      ([key, text]) => String(placeholders(text)) !== String(placeholders(spanish.get(key) ?? "")),
    );
    expect(different.map(([key]) => key)).toEqual([]);
  });

  it("are never empty", () => {
    const empty = [...english, ...spanish].filter(([, text]) => text.trim() === "");
    expect(empty.map(([key]) => key)).toEqual([]);
  });

  it("give every reason a quote is lost its own Spanish text", () => {
    const untranslated = PLAN_LOST_REASONS.filter((code) => {
      const key = `enums.planLostReason.${code}`;
      return spanish.get(key) === undefined || spanish.get(key) === english.get(key);
    });
    expect(untranslated).toEqual([]);
  });

  it("give every reason a visit is cancelled its own Spanish text, and the select its label", () => {
    const keys = [
      ...CANCEL_REASONS.map((code) => `enums.cancelReason.${code}`),
      "agenda.cancelReasonLabel",
      "agenda.cancelReason",
      "agenda.confirmList.reasonLabel",
      "agenda.confirmList.reasonEmpty",
    ];
    expect(keys.filter((key) => !english.get(key) || spanish.get(key) === english.get(key))).toEqual([]);
  });

  it("say what the reason on a visit's page is for", () => {
    expect(english.get("agenda.cancelReasonLabel")).toBe("Reason for cancelling (optional)");
    expect(spanish.get("agenda.cancelReasonLabel")).toBe("Motivo de la cancelación (opcional)");
  });

  it("give the list of visits to confirm real Spanish and plural counts", () => {
    const keys = [...english.keys()].filter((key) => key.startsWith("agenda.confirmList."));
    expect(keys.length).toBeGreaterThan(8);
    expect(keys.filter((key) => spanish.get(key) === english.get(key))).toEqual([]);
    expect(placeholders(english.get("agenda.confirmList.subtitle")!)).toEqual(["count:plural"]);
    expect(english.get("agenda.confirmList.today")).toBe("Today");
    expect(spanish.get("agenda.confirmList.today")).toBe("Hoy");
  });

  it("offer the call to give a new date in both languages", () => {
    const keys = [
      "agenda.rebookCall.offer",
      "agenda.rebookCall.offerNamed",
      "agenda.rebookCall.leave",
      "agenda.rebookCall.dismiss",
      "agenda.rebookCall.left",
      "agenda.rebookCall.leftLink",
      "errors.has_live_visit",
      "tasks.rebookCallTitle",
    ];
    expect(keys.filter((key) => !english.has(key) || !spanish.has(key))).toEqual([]);
    expect(keys.filter((key) => spanish.get(key) === english.get(key))).toEqual([]);
    expect(english.get("tasks.rebookCallTitle")).toBe("Call to give a new date");
    expect(spanish.get("tasks.rebookCallTitle")).toBe("Llamar para dar otra cita");
    expect(placeholders(english.get("agenda.rebookCall.offerNamed")!)).toEqual(["name:argument"]);
    expect(placeholders(english.get("agenda.rebookCall.left")!)).toEqual(["date:argument"]);
  });

  it("name the parts of the day that suit a new date in both languages, with no evening", () => {
    const labels = DAY_PARTS.map((part) => `enums.dayPart.${part}`);
    expect(labels.map((key) => english.get(key))).toEqual(["Morning", "Afternoon", "Any"]);
    expect(labels.map((key) => spanish.get(key))).toEqual(["Mañana", "Tarde", "Cualquiera"]);
    expect([...english.keys()].filter((key) => key.startsWith("enums.dayPart."))).toEqual(labels);
    const keys = ["agenda.rebookCall.dayPart", "agenda.dayPart"];
    expect(keys.filter((key) => !english.has(key) || spanish.get(key) === english.get(key))).toEqual([]);
  });

  it("give the Needs action block and the waiting filter real Spanish and plural counts", () => {
    const lines = ["quotes", "leads", "recalls"].map((line) => `reports.needsAction.${line}`);
    const keys = [
      "reports.needsAction.title",
      ...lines,
      ...lines.map((key) => `${key}None`),
      "pipeline.waiting",
      "pipeline.waitingOver7",
    ];
    expect(keys.filter((key) => !english.has(key) || !spanish.has(key))).toEqual([]);
    expect(keys.filter((key) => spanish.get(key) === english.get(key))).toEqual([]);
    for (const key of lines) expect(placeholders(english.get(key)!)).toContain("count:plural");
    expect(placeholders(english.get("reports.needsAction.leads")!)).toContain("minutes:argument");
  });

  it("name the Excel CSV format in English in the English text", () => {
    const text = english.get("errors.csv_encoding");
    expect(text).toContain("“CSV UTF-8 (Comma delimited)”");
    expect(text).not.toContain("delimitado");
  });

  it("name every action the access log can hold", () => {
    const source = globSync("src/server/**/*.ts").map((file) => readFileSync(file, "utf8"));
    const actions = source
      .flatMap((text) => [...text.matchAll(/\baction:\s*([^;]*?)(?:,\s*\w+:|\}|,\s*\n)/g)])
      .flatMap(([, value]) => [...value!.matchAll(/"([a-z_]+\.[a-z_]+)"/g)].map(([, name]) => name!));
    expect(actions.length).toBeGreaterThan(60);
    const unnamed = actions.filter((name) => !english.has(`audit.actions.${name.replace(".", "_")}`));
    expect([...new Set(unnamed)]).toEqual([]);
  });

  it("the placeholder reader tells arguments from plural branches", () => {
    expect(placeholders("{count, plural, one {# visit for {name}} other {# visits for {name}}}")).toEqual([
      "count:plural",
      "name:argument",
    ]);
    expect(placeholders("{count, plural, one {visit} other {visits}}")).toEqual(["count:plural"]);
  });
});
