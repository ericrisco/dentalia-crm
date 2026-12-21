"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog as Radix } from "radix-ui";
import { createContext, type ReactNode, useContext, useState } from "react";
import { cn } from "@/lib/utils";

const CloseContext = createContext<() => void>(() => {});
/** Closes the dialog that contains the caller. Outside a dialog it does nothing. */
export const useCloseDialog = () => useContext(CloseContext);

interface DialogProps {
  title: string;
  description?: string;
  trigger?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  wide?: boolean;
}

export function Dialog({
  title,
  description,
  trigger,
  children,
  open: controlled,
  onOpenChange,
  wide,
}: DialogProps) {
  const t = useTranslations("common");
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  return (
    <Radix.Root open={open} onOpenChange={setOpen}>
      {trigger ? <Radix.Trigger asChild>{trigger}</Radix.Trigger> : null}
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-text/40" />
        <Radix.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-sheet bg-surface p-5 shadow-xl sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sheet sm:p-6",
            wide ? "sm:max-w-3xl" : "sm:max-w-lg",
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <Radix.Title className="text-xl font-semibold">{title}</Radix.Title>
              {description ? (
                <Radix.Description className="mt-1 text-muted">{description}</Radix.Description>
              ) : null}
            </div>
            <Radix.Close
              className="-mt-1 -mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-active"
              aria-label={t("close")}
            >
              <X className="size-5" aria-hidden />
            </Radix.Close>
          </div>
          <CloseContext value={() => setOpen(false)}>{children}</CloseContext>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
