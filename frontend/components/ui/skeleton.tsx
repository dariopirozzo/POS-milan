import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[24px] bg-[linear-gradient(90deg,rgba(217,229,221,0.45),rgba(255,255,255,0.9),rgba(217,229,221,0.45))] bg-[length:200%_100%]",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
