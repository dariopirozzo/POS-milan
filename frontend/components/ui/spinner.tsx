import { cn } from "@/lib/utils";

type SpinnerProps = React.ComponentProps<"span"> & {
  size?: "sm" | "md" | "lg";
};

export function Spinner({ className, size = "md", ...props }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label="Cargando"
      className={cn(
        "inline-block shrink-0 animate-spin rounded-full border-[3px] border-current border-r-transparent",
        size === "sm" && "h-4 w-4 border-2",
        size === "md" && "h-6 w-6",
        size === "lg" && "h-10 w-10 border-4",
        className,
      )}
      {...props}
    />
  );
}

export function LoadingState({ label = "Cargando información...", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex min-h-[280px] items-center justify-center p-8", className)} aria-live="polite">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-strong)] shadow-[var(--shadow-sm)]">
          <Spinner size="lg" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[var(--foreground)]">Un momento</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{label}</p>
        </div>
      </div>
    </div>
  );
}
