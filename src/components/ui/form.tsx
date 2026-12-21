"use client";

import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import { type FormState } from "@/lib/form-state";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { useCloseDialog } from "./dialog";
import { useToast } from "./toast";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
interface FormContextValue {
  state: FormState;
  pending: boolean;
}
const FormContext = createContext<FormContextValue>({ state: { status: "idle" }, pending: false });
export const useFormState = () => useContext(FormContext);

export function useErrorText() {
  const t = useTranslations("errors");
  return (state: FormState) => {
    if (state.status !== "error") return null;
    return t.has(state.code as never) ? t(state.code as never, state.params as never) : t("unexpected");
  };
}

/**
 * Says that an action worked as soon as it does. An effect would come too late: the fresh page may no longer
 * have the form or button that started it.
 */
function useAnnouncedAction(action: Action, success?: string) {
  const toast = useToast();
  return useActionState(
    async (state: FormState, data: FormData) => {
      const result = await action(state, data);
      if (result.status === "ok" && success) toast(success);
      return result;
    },
    { status: "idle" } as FormState,
  );
}

/**
 * Form bound to a server action. Keeps what the person typed when the server refuses it, shows the reason
 * beside the field, moves focus to the first problem, and closes its dialog when it works.
 */
export function ActionForm({
  action,
  success,
  onSuccess,
  children,
  className,
  reset,
}: {
  action: Action;
  success?: string;
  onSuccess?: (state: FormState) => void;
  children: ReactNode;
  className?: string;
  reset?: boolean;
}) {
  const [state, dispatch, pending] = useAnnouncedAction(action, success);
  const form = useRef<HTMLFormElement>(null);
  const close = useCloseDialog();
  const toast = useToast();
  const errorText = useErrorText();
  const callbacks = useRef({ close, toast, onSuccess, reset, errorText });
  useEffect(() => {
    callbacks.current = { close, toast, onSuccess, reset, errorText };
  });
  useEffect(() => {
    if (state.status === "ok") {
      const now = callbacks.current;
      if (now.reset) form.current?.reset();
      if (now.onSuccess) now.onSuccess(state);
      else now.close();
    }
    if (state.status === "error") {
      const invalid =
        form.current?.querySelector<HTMLElement>("[aria-invalid=true]") ??
        form.current?.querySelector<HTMLElement>("[data-form-error]");
      if (invalid) invalid.focus();
      // The problem is in something this form does not show: say it anyway.
      else callbacks.current.toast(callbacks.current.errorText(state) ?? "", "negative");
    }
  }, [state]);
  const general =
    state.status === "error" && !Object.keys(state.fields ?? {}).length ? errorText(state) : null;
  return (
    <form
      ref={form}
      action={dispatch}
      onSubmit={(event) => {
        // Dispatching by hand keeps React from clearing the fields when the server answers with an error.
        event.preventDefault();
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(() => dispatch(data));
      }}
      className={cn("space-y-4", className)}
      noValidate
    >
      <FormContext value={{ state, pending }}>
        {general ? (
          <p
            data-form-error
            tabIndex={-1}
            role="alert"
            className="rounded-card bg-negative-soft px-4 py-3 text-negative"
          >
            {general}
          </p>
        ) : null}
        {children}
      </FormContext>
    </form>
  );
}

export function SubmitButton({ children, ...props }: ComponentProps<typeof Button>) {
  const { pending } = useFormState();
  return (
    <Button type="submit" variant="primary" disabled={pending} aria-busy={pending} {...props}>
      {children}
    </Button>
  );
}

function useField(name: string) {
  const { state } = useFormState();
  const id = useId();
  const v = useTranslations("validation");
  const e = useTranslations("errors");
  const code = state.status === "error" ? state.fields?.[name] : undefined;
  const params = state.status === "error" ? state.params : undefined;
  const error = code
    ? v.has(code as never)
      ? v(code as never)
      : e.has(code as never)
        ? e(code as never, params as never)
        : v("invalid")
    : null;
  return { id, error, describedBy: error ? `${id}-error` : undefined };
}

interface FieldProps {
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  optional,
  className,
  children,
}: Omit<FieldProps, "name"> & { id: string; error: string | null; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
        {optional ? <span className="ml-1.5 text-sm font-normal text-muted">{t("optional")}</span> : null}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-negative">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const describe = (id: string, hint: ReactNode, describedBy?: string) =>
  [hint ? `${id}-hint` : null, describedBy].filter(Boolean).join(" ") || undefined;

export function TextField({
  name,
  label,
  hint,
  optional,
  className,
  ...props
}: FieldProps & Omit<ComponentProps<"input">, "name" | "className">) {
  const { id, error, describedBy } = useField(name);
  return (
    <FieldFrame {...{ id, label, hint, error, optional, className }}>
      <input
        id={id}
        name={name}
        className="control"
        aria-invalid={error ? true : undefined}
        aria-describedby={describe(id, hint, describedBy)}
        required={!optional}
        {...props}
      />
    </FieldFrame>
  );
}

export function TextareaField({
  name,
  label,
  hint,
  optional,
  className,
  rows = 3,
  ...props
}: FieldProps & Omit<ComponentProps<"textarea">, "name" | "className">) {
  const { id, error, describedBy } = useField(name);
  return (
    <FieldFrame {...{ id, label, hint, error, optional, className }}>
      <textarea
        id={id}
        name={name}
        rows={rows}
        className="control h-auto py-2.5"
        aria-invalid={error ? true : undefined}
        aria-describedby={describe(id, hint, describedBy)}
        required={!optional}
        {...props}
      />
    </FieldFrame>
  );
}

export type Option = { value: string; label: string };

export function SelectField({
  name,
  label,
  hint,
  optional,
  className,
  options,
  placeholder,
  ...props
}: FieldProps &
  Omit<ComponentProps<"select">, "name" | "className"> & { options: Option[]; placeholder?: string }) {
  const { id, error, describedBy } = useField(name);
  return (
    <FieldFrame {...{ id, label, hint, error, optional, className }}>
      <select
        id={id}
        name={name}
        className="control"
        aria-invalid={error ? true : undefined}
        aria-describedby={describe(id, hint, describedBy)}
        required={!optional}
        {...props}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

export function CheckboxField({
  name,
  label,
  hint,
  className,
  ...props
}: FieldProps & Omit<ComponentProps<"input">, "name" | "type" | "className">) {
  const { id, error, describedBy } = useField(name);
  return (
    <div className={className}>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
        <input
          id={id}
          name={name}
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-primary"
          aria-describedby={describe(id, hint, describedBy)}
          {...props}
        />
        <span>
          {label}
          {hint ? (
            <span id={`${id}-hint`} className="block text-sm text-muted">
              {hint}
            </span>
          ) : null}
        </span>
      </label>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-negative">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Several checkboxes that share a name. */
export function CheckboxGroup({
  name,
  legend,
  options,
  defaultValue = [],
  hint,
}: {
  name: string;
  legend: string;
  options: (Option & { hint?: string; disabled?: boolean })[];
  defaultValue?: string[];
  hint?: string;
}) {
  const { id, error, describedBy } = useField(name);
  return (
    <fieldset aria-describedby={describe(id, hint, describedBy)}>
      <legend className="mb-1 font-medium">{legend}</legend>
      {hint ? (
        <p id={`${id}-hint`} className="mb-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn("flex min-h-11 items-start gap-3 py-2", option.disabled && "text-muted")}
          >
            <input
              type="checkbox"
              name={name}
              value={option.value}
              defaultChecked={defaultValue.includes(option.value)}
              disabled={option.disabled}
              aria-invalid={error ? true : undefined}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span>
              {option.label}
              {option.hint ? <span className="block text-sm text-muted">{option.hint}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-negative">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export const FormGrid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
);
export const FormFooter = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 pt-2">{children}</div>
);

/** A form that is only a button: complete, confirm, revoke. */
export function ActionButton({
  action,
  success,
  children,
  hidden,
  ...props
}: { action: Action; success?: string; hidden?: Record<string, string> } & Omit<
  ComponentProps<typeof Button>,
  "hidden" | "action"
>) {
  const toast = useToast();
  const errorText = useErrorText();
  const [state, dispatch, pending] = useAnnouncedAction(action, success);
  const callbacks = useRef({ toast, errorText });
  useEffect(() => {
    callbacks.current = { toast, errorText };
  });
  useEffect(() => {
    if (state.status === "error")
      callbacks.current.toast(callbacks.current.errorText(state) ?? "", "negative");
  }, [state]);
  return (
    <form action={dispatch} className="contents">
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" disabled={pending} aria-busy={pending} {...props}>
        {children}
      </Button>
    </form>
  );
}
