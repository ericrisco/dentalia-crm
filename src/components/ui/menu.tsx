"use client";

import { DropdownMenu as Radix } from "radix-ui";
import { type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Menu({
  trigger,
  children,
  align = "end",
  label,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  label?: string;
}) {
  return (
    <Radix.Root modal={false}>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className="z-50 min-w-56 rounded-card border border-border bg-surface p-1.5 shadow-lg"
        >
          {label ? <Radix.Label className="px-3 py-1.5 text-sm text-muted">{label}</Radix.Label> : null}
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export function MenuItem({ className, ...props }: ComponentProps<typeof Radix.Item>) {
  return (
    <Radix.Item
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-3 outline-none select-none data-disabled:cursor-default data-disabled:text-muted data-highlighted:bg-active [&_svg]:size-[18px]",
        className,
      )}
      {...props}
    />
  );
}

export const MenuSeparator = () => <Radix.Separator className="my-1.5 h-px bg-rule" />;
