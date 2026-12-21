import { type ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Tables scroll inside their own box on narrow screens, never the page. */
export function Table({ className, label, ...props }: ComponentProps<"table"> & { label: string }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className={cn("w-full border-collapse text-left", className)} {...props} />
    </div>
  );
}
export const Th = ({ className, ...props }: ComponentProps<"th">) => (
  <th
    scope="col"
    className={cn(
      "px-3 py-2.5 text-sm font-normal whitespace-nowrap text-muted first:pl-5 last:pr-5",
      className,
    )}
    {...props}
  />
);
export const Td = ({ className, ...props }: ComponentProps<"td">) => (
  <td className={cn("px-3 py-3 align-middle first:pl-5 last:pr-5", className)} {...props} />
);
export const Tr = ({ className, ...props }: ComponentProps<"tr">) => (
  <tr className={cn("border-t border-rule", className)} {...props} />
);
