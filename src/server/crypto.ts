import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "./env";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** 256 bits of randomness, safe in URLs and cookies. */
export const randomToken = () => randomBytes(32).toString("base64url");

function key(purpose: string): Buffer {
  return createHmac("sha256", Buffer.from(env().APP_SECRET, "base64")).update(purpose).digest();
}

/** Keyed hash for values someone could guess (phone, national ID) and for API tokens. */
export function keyedHash(purpose: string, value: string): string {
  return createHmac("sha256", key(purpose)).update(value).digest("hex");
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key("encryption"), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(sealed: string): string {
  const [iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  if (!iv || !tag || !body) throw new Error("Malformed secret");
  const decipher = createDecipheriv("aes-256-gcm", key("encryption"), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
