"use client";

import * as React from "react";

import { cn, normalizeNumberInputValue } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  (
    {
      className,
      type,
      inputMode,
      onChange,
      onFocus,
      onBlur,
      onPointerDown,
      onClick,
      ...props
    },
    ref,
  ) => {
    const selectAfterClick = React.useRef(false);
    const numeric =
      type === "number" || inputMode === "numeric" || inputMode === "decimal";

    return (
      <input
        type={type}
        inputMode={inputMode}
        onChange={(event) => {
          if (type === "number") {
            const normalized = normalizeNumberInputValue(
              event.currentTarget.value,
            );
            if (event.currentTarget.value !== normalized)
              event.currentTarget.value = normalized;
          }
          onChange?.(event);
        }}
        onPointerDown={(event) => {
          selectAfterClick.current =
            numeric &&
            !event.currentTarget.readOnly &&
            event.currentTarget.ownerDocument.activeElement !==
              event.currentTarget;
          onPointerDown?.(event);
        }}
        onFocus={(event) => {
          if (numeric && !event.currentTarget.readOnly)
            event.currentTarget.select();
          onFocus?.(event);
        }}
        onClick={(event) => {
          if (selectAfterClick.current) event.currentTarget.select();
          selectAfterClick.current = false;
          onClick?.(event);
        }}
        onBlur={(event) => {
          selectAfterClick.current = false;
          onBlur?.(event);
        }}
        className={cn(
          "flex h-12 w-full min-w-0 rounded-xl border border-[var(--border-strong)] bg-white px-4 py-2 text-base text-[var(--foreground)] sm:text-sm shadow-[var(--shadow-sm)] transition-all placeholder:text-[var(--muted)] focus-visible:border-[var(--primary)] focus-visible:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
