import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-28 w-full min-w-0 rounded-xl border border-[var(--border-strong)] bg-white px-4 py-3 text-base text-[var(--foreground)] sm:text-sm shadow-[var(--shadow-sm)] transition-all placeholder:text-[var(--muted)] focus-visible:border-[var(--primary)] focus-visible:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
