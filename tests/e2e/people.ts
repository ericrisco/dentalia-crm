import { type Browser, type Page } from "@playwright/test";
import { DEMO_PASSWORD, STAFF } from "../../src/server/db/seed/data";

export const PASSWORD = DEMO_PASSWORD;
export type Person = "javier" | "ana" | "marta" | "rocio" | "laura" | "pilar" | "elena" | "tomas";
export const PEOPLE: Person[] = ["javier", "ana", "marta", "rocio", "laura", "pilar", "elena", "tomas"];
export const emailOf = (person: Person) => STAFF.find((row) => row.key === person)!.email;
export const session = (person: Person) => `test-results/sessions/${person}.json`;

/** A second person in the same journey, in their own browser. */
export async function pageAs(browser: Browser, person: Person): Promise<Page> {
  return (await browser.newContext({ storageState: session(person) })).newPage();
}
export const unique = () => Math.random().toString(36).slice(2, 8);
