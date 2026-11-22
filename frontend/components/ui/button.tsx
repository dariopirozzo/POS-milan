import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)] disabled:pointer-events-none disabled:opacity-55 active:translate-y-px",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--primary-strong)] text-white shadow-[var(--shadow-sm)] hover:bg-[var(--primary-hover)]",
        secondary:
          "bg-[var(--secondary)] text-white shadow-[var(--shadow-sm)] hover:bg-[var(--primary-strong)]",
        outline:
          "border border-[var(--border-strong)] bg-white text-[var(--foreground)] shadow-[var(--shadow-sm)] hover:border-[var(--primary)] hover:bg-[var(--background)]",
        ghost:
          "bg-transparent text-[var(--secondary)] hover:bg-[var(--background)]",
        destructive:
          "bg-[var(--danger)] text-white shadow-[0_14px_24px_-18px_rgba(212,61,51,0.7)] hover:bg-[#bf3128]",
        success:
          "bg-[var(--success)] text-white shadow-[var(--shadow-sm)] hover:bg-[var(--success-hover)]",
        warning:
          "bg-[var(--tertiary)] text-[#402800] shadow-[var(--shadow-sm)] hover:bg-[var(--whole-wheat)]",
      },
      size: {
        default: "h-11 px-4",
        sm: "h-9 rounded-xl px-3 text-xs",
        lg: "h-12 rounded-xl px-6 text-sm",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";

    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
