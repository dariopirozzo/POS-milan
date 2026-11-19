"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-[32px] border border-[var(--border)] bg-[var(--card)] p-8 text-center shadow-[0_22px_50px_-36px_rgba(28,39,39,0.35)] backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--muted)]">
          Milan
        </p>
        <h2 className="mt-4 text-3xl font-semibold text-[var(--foreground)]">
          Algo no salió como esperábamos
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-[var(--muted)]">
          No pudimos cargar esta pantalla. Podés volver a intentarlo sin perder tu sesión.
        </p>
        <Button className="mt-6" onClick={() => reset()}>
          Volver a intentar
        </Button>
      </div>
    </div>
  );
}
