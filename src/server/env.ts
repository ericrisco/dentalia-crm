import { z } from "zod";

const schema = z.object({
  APP_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length >= 32, "APP_SECRET must be 32+ bytes in base64"),
  SMTP_URL: z.string().default("smtp://localhost:1025"),
  MAIL_FROM: z.string().default("Dentalia CRM <no-reply@dentalia.example>"),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Read lazily so `next build` works without runtime configuration. */
export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
