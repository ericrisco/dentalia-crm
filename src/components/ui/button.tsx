import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { type ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:size-[18px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary text-white hover:bg-primary-hover",
        secondary: "border border-control bg-surface hover:bg-raised",
        ghost: "hover:bg-active",
        danger: "border border-negative/50 bg-surface text-negative hover:bg-negative-soft",
        link: "text-accent underline underline-offset-4 hover:text-primary",
      },
      size: { md: "h-11 px-4", sm: "h-9 px-3 text-sm", icon: "size-11", inline: "h-auto p-0" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, type = "button", ...props }: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  return asChild ? (
    <Slot.Root data-variant={variant} className={classes} {...props} />
  ) : (
    <button type={type} data-variant={variant} className={classes} {...props} />
  );
}
