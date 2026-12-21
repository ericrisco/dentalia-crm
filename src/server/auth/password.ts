import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";

/** OWASP baseline for argon2id (the library default algorithm): 19 MiB, 2 passes, 1 lane. */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const newPassword = z.string({ error: "required" }).min(12, "password_short").max(128, "too_long");

export const hashPassword = (password: string) => hash(password, OPTIONS);

let decoy: Promise<string> | undefined;

/** Takes the same time whether or not the account exists, so login does not reveal who has one. */
export async function checkPassword(stored: string | null | undefined, password: string): Promise<boolean> {
  decoy ??= hashPassword("no account has this password");
  const matches = await verify(stored ?? (await decoy), password);
  return Boolean(stored) && matches;
}
