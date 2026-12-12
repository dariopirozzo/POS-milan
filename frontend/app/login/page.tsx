"use client";

import { ArrowRight, LockKeyhole, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { MilanWordmark } from "@/components/layout/milan-wordmark";
import { ApiError } from "@/lib/api/client";
import { getLoginStatus, login } from "@/lib/api";
import { clearStoredAuthSession, getStoredAuthSession, setStoredAuthSession } from "@/lib/auth/session";

export default function LoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [accessNotice, setAccessNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<"loading" | "available" | "empty" | "error">("loading");
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = useMemo(() => searchParams.get("next") || "/dashboard", [searchParams]);

  useEffect(() => {
    const reason = searchParams.get("reason");

    if (reason !== "session-expired") {
      return;
    }

    toast.error("Tu sesión venció. Volvé a ingresar para continuar.");
  }, [searchParams]);

  useEffect(() => {
    let isMounted = true;

    getLoginStatus().then(({ available }) => {
      if (!isMounted) return;
      if (!available) {
        clearStoredAuthSession();
        setStatus("empty");
      } else if (getStoredAuthSession()?.token) {
        router.replace(getStoredAuthSession()?.user.role === "employee" ? "/pos" : nextPath);
      } else {
        setStatus("available");
      }
    }).catch(() => {
      if (isMounted) setStatus("error");
    });

    return () => {
      isMounted = false;
    };
  }, [nextPath, router]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!identifier.trim() || !password) {
      toast.error("Usuario y contraseña son obligatorios");
      return;
    }

    setAccessNotice("");
    setIsSubmitting(true);

    try {
      const session = await login({ identifier: identifier.trim(), password });
      setStoredAuthSession(session);

      toast.success("Bienvenido nuevamente");
      router.replace(session.user.role === "employee" ? "/pos" : nextPath);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setPassword("");
        setAccessNotice(error.message);
        return;
      }
      const message = error instanceof Error ? error.message : "No se pudo iniciar sesión";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden p-4 sm:p-6 lg:p-10">
      <Card className="w-full max-w-[510px] overflow-hidden border-t-4 border-t-[var(--primary-strong)] shadow-[var(--shadow-lg)]">
        <div className="relative px-2 py-6 sm:px-8 sm:py-9">
          <CardHeader className="items-center px-4 pb-6 text-center sm:px-6">
            <div className="mb-3 flex w-full max-w-[205px] justify-center rounded-2xl bg-[var(--cream)] px-5 py-3 shadow-sm">
              <MilanWordmark className="h-auto w-full" />
            </div>
            <CardTitle className="text-3xl text-[var(--foreground)]">
              {status === "available" && "Ingresá a Milan"}
              {status === "empty" && "Por favor, ponerse en contacto con el administrador."}
              {status === "loading" && "Verificando acceso…"}
              {status === "error" && "No se pudo verificar el acceso"}
            </CardTitle>
          </CardHeader>
          {status === "error" && (
            <CardContent className="text-center">
              <Button onClick={() => window.location.reload()}>Reintentar</Button>
            </CardContent>
          )}
          {status === "available" && (
            <CardContent className="px-4 sm:px-6">
              <form className="space-y-4" onSubmit={handleSubmit} onChange={() => setAccessNotice("")}>
                <div className="space-y-2">
                  <Label htmlFor="identifier">
                    Usuario o correo electrónico
                  </Label>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input
                      id="identifier"
                      type="text"
                      className="pl-11"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Tu usuario"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">
                    Contraseña
                  </Label>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input
                      id="password"
                      type="password"
                      className="pl-11"
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </div>
                </div>

                {accessNotice && (
                  <div role="alert" className="flex items-start gap-3 rounded-xl border border-[#ecd2cf] bg-[#fff4f2] p-3 text-sm text-[var(--danger)]">
                    <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <p>{accessNotice}</p>
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <Spinner size="sm" /> : null}
                  {isSubmitting ? "Conectando..." : "Ingresar"}
                  {!isSubmitting ? <ArrowRight className="h-4 w-4" /> : null}
                </Button>
              </form>
            </CardContent>
          )}
        </div>
      </Card>
    </main>
  );
}
