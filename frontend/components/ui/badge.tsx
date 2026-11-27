import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-3.5 py-1.5 text-sm font-bold shadow-[0_1px_2px_rgba(59,42,33,0.08)]",
  {
    variants: {
      variant: {
        default: "border-[rgba(48,89,75,0.2)] bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]",
        secondary: "border-[rgba(69,90,100,0.18)] bg-[rgba(69,90,100,0.14)] text-[var(--secondary)]",
        success: "border-[#acd0bf] bg-[#dcefe5] text-[#194d39]",
        warning: "border-[#efca71] bg-[#fff0c7] text-[#694700]",
        destructive: "border-[#e3a19c] bg-[#fde3e0] text-[#8f2f29]",
        outline: "border-[var(--border-strong)] bg-white text-[var(--secondary)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

interface BadgeProps extends React.ComponentProps<"span">, VariantProps<typeof badgeVariants> {
  tooltip?: React.ReactNode;
}

function Badge({ className, variant, tooltip, ...props }: BadgeProps) {
  const badge = <span className={cn(badgeVariants({ variant }), className)} {...props} />;

  return tooltip ? <Tooltip content={tooltip}>{badge}</Tooltip> : badge;
}

export { Badge, badgeVariants };
