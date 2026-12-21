/** What a server action answers to a form. Codes are translated in the browser. */
export type FormState =
  | { status: "idle" }
  | { status: "ok"; data?: unknown }
  | {
      status: "error";
      code: string;
      params?: Record<string, string | number>;
      fields?: Record<string, string>;
    };
