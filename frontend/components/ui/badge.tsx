import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]",
        secondary: "border-transparent bg-[rgba(69,90,100,0.12)] text-[var(--secondary)]",
        success: "border-transparent bg-[var(--eucalyptus-soft)] text-[var(--primary-strong)]",
        warning: "border-transparent bg-[rgba(255,179,0,0.18)] text-[#7a5200]",
        destructive: "border-transparent bg-[rgba(212,61,51,0.14)] text-[var(--danger)]",
        outline: "border-[var(--border-strong)] bg-white/80 text-[var(--secondary)]",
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
