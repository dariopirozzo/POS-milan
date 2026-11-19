"use client";

import { ArrowRight, LockKeyhole, Mail, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { MilanWordmark } from "@/components/layout/milan-wordmark";
import { getBootstrapStatus, login, registerInitialUser } from "@/lib/api";
import { getProducts } from "@/lib/api/products";
import { getStoredAuthSession, setStoredAuthSession } from "@/lib/auth/session";

export default function LoginPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [isCheckingSetup, setIsCheckingSetup] = useState(true);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = useMemo(() => searchParams.get("next") || "/dashboard", [searchParams]);

  useEffect(() => {
    if (getStoredAuthSession()?.token) {
      router.replace(nextPath);
    }
  }, [nextPath, router]);

  useEffect(() => {
    const reason = searchParams.get("reason");

    if (reason !== "session-expired") {
      return;
    }

    toast.error("Tu sesión venció. Volvé a ingresar para continuar.");
  }, [searchParams]);

  useEffect(() => {
    let isMounted = true;

    const loadBootstrapStatus = async () => {
      try {
        const status = await getBootstrapStatus();

        if (isMounted) {
          setRequiresSetup(status.requiresSetup);
        }
      } catch (error) {
        if (isMounted) {
          const message =
            error instanceof Error ? error.message : "No se pudo verificar la configuración inicial";
          toast.error(message);
        }
      } finally {
        if (isMounted) {
          setIsCheckingSetup(false);
        }
      }
    };

    void loadBootstrapStatus();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!email || !password || (requiresSetup && !name.trim())) {
      toast.error(
        requiresSetup
          ? "Nombre, email y contraseña son obligatorios"
          : "Email y contraseña son obligatorios",
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const session = requiresSetup
        ? await registerInitialUser({ name: name.trim(), email, password })
        : await login({ email, password });

      setStoredAuthSession(session);

      // Warm product cache right after login so POS and product search can work offline.
      try {
        await getProducts();
      } catch {
        // Non-blocking by design: login should continue even if warmup fails.
      }

      toast.success(requiresSetup ? "Cuenta inicial creada" : "Bienvenido nuevamente");
      router.replace(nextPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo iniciar sesión";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden p-4 sm:p-6 lg:p-10">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[var(--roasted-peach)]/35 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-[var(--eucalyptus)]/40 blur-3xl" />
      <Card className="relative w-full max-w-[510px] overflow-hidden border-white/15 bg-[image:var(--milan-header)] text-white shadow-[var(--shadow-lg)] ring-1 ring-white/15">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border-[48px] border-white/10" />
        <div className="pointer-events-none absolute -bottom-36 -left-28 h-72 w-72 rounded-full bg-white/5" />
        <div className="relative px-2 py-6 sm:px-8 sm:py-9">
          <CardHeader className="items-center px-4 pb-6 text-center sm:px-6">
            <div className="mb-3 flex w-full max-w-[205px] justify-center rounded-2xl bg-[var(--cream)] px-5 py-3 shadow-sm">
              <MilanWordmark className="h-auto w-full" />
            </div>
            <CardDescription className="text-white/70">
              {isCheckingSetup
                ? "Verificando estado"
                : requiresSetup
                  ? "Configuración inicial"
                  : "Acceso"}
            </CardDescription>
            <CardTitle className="text-3xl text-white">
              {requiresSetup ? "Creá la cuenta administradora" : "Ingresá a Milan"}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <form className="space-y-4" onSubmit={handleSubmit}>
              {requiresSetup ? (
                <div className="space-y-2">
                  <Label htmlFor="name" className="text-white/90">
                    Nombre
                  </Label>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <Input
                      id="name"
                      className="border-white/20 bg-white/95 pl-11"
                      autoComplete="name"
                      placeholder="Tu nombre"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </div>
                </div>
              ) : null}

              <div className="space-y-2">
                <Label htmlFor="email" className="text-white/90">
                  Correo electrónico
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <Input
                    id="email"
                    type="email"
                    className="border-white/20 bg-white/95 pl-11"
                    autoComplete="email"
                    placeholder="vos@negocio.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="password" className="text-white/90">
                  Contraseña
                </Label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <Input
                    id="password"
                    type="password"
                    className="border-white/20 bg-white/95 pl-11"
                    autoComplete={requiresSetup ? "new-password" : "current-password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full bg-[var(--cream)] text-[var(--primary-strong)] shadow-[var(--shadow-sm)] hover:bg-[var(--whole-wheat)]"
                disabled={isSubmitting || isCheckingSetup}
              >
                {isSubmitting || isCheckingSetup ? <Spinner size="sm" /> : null}
                {isCheckingSetup
                  ? "Verificando..."
                  : isSubmitting
                    ? requiresSetup
                      ? "Creando cuenta..."
                      : "Conectando..."
                    : requiresSetup
                      ? "Crear cuenta inicial"
                      : "Ingresar"}
                {!isSubmitting && !isCheckingSetup ? <ArrowRight className="h-4 w-4" /> : null}
              </Button>
            </form>
          </CardContent>
        </div>
      </Card>
    </main>
  );
}
