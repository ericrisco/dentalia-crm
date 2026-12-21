"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionForm, FormFooter, SubmitButton, TextField } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { importLeadsAction } from "../actions";

interface Result {
  imported: number;
  errors: { line: number; field: string; code: string }[];
}

export function ImportForm() {
  const t = useTranslations("leads");
  const v = useTranslations("validation");
  const [result, setResult] = useState<Result | null>(null);
  return (
    <>
      <ActionForm
        action={importLeadsAction}
        reset
        onSuccess={(state) => setResult(state.status === "ok" ? (state.data as Result) : null)}
      >
        <TextField
          name="file"
          type="file"
          accept=".csv,text/csv"
          label={t("importFile")}
          className="[&_input]:h-auto [&_input]:py-2"
        />
        <FormFooter>
          <SubmitButton>{t("importAction")}</SubmitButton>
        </FormFooter>
      </ActionForm>
      {result ? (
        <div className="mt-5 space-y-3">
          <Notice tone={result.errors.length ? "warning" : "positive"} role="status">
            {t("importDone", { count: result.imported, errors: result.errors.length })}
          </Notice>
          {result.errors.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {result.errors.slice(0, 50).map((error) => (
                <li key={error.line}>
                  {t("importError", {
                    line: error.line,
                    field: error.field,
                    reason: v.has(error.code as never) ? v(error.code as never) : v("invalid"),
                  })}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
