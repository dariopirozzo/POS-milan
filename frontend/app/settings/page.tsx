"use client";

import { useState } from "react";
import { Building2, Eye, EyeOff, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  useChangePassword,
  useCreateAfipTestTicket,
  useSettings,
  useUpdateBusinessSettings,
  useUpdateProfile,
} from "@/lib/hooks/use-settings";
import type { AfipTestTicketResponse, SettingsResponse } from "@/lib/api";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 2,
  }).format(value);
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function ProfileCard({ data }: { data: SettingsResponse }) {
  const updateProfile = useUpdateProfile();
  const [name, setName] = useState(data.profile.name);
  const [email, setEmail] = useState(data.profile.email);

  return (
    <Card className="border-[var(--whole-wheat)] bg-[linear-gradient(145deg,#ffffff,var(--eucalyptus-soft))]">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--eucalyptus-soft)] text-[var(--success)]"><UserRound className="h-5 w-5" /></span>
          <div><p className="text-xs font-medium text-[var(--muted)]">Cuenta personal</p><CardTitle>Mi perfil</CardTitle></div>
        </div>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();

            try {
              await updateProfile.mutateAsync({ name, email });
              toast.success("Perfil actualizado");
            } catch (error) {
              const message = error instanceof Error ? error.message : "No se pudo actualizar el perfil";
              toast.error(message);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="profile-name">Nombre</Label>
            <Input
              id="profile-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-email">Correo electrónico</Label>
            <Input
              id="profile-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={updateProfile.isPending}>
            {updateProfile.isPending ? <Spinner size="sm" /> : null}
            {updateProfile.isPending ? "Guardando..." : "Guardar perfil"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function PasswordCard() {
  const changePassword = useChangePassword();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  return (
    <Card className="border-[#f1e2bd] bg-[linear-gradient(145deg,#ffffff,#fffaf0)]">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff0c9] text-[#a96c08]"><ShieldCheck className="h-5 w-5" /></span>
          <div><p className="text-xs font-medium text-[var(--muted)]">Seguridad</p><CardTitle>Cambiar contraseña</CardTitle></div>
        </div>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();

            try {
              await changePassword.mutateAsync({ currentPassword, newPassword });
              setCurrentPassword("");
              setNewPassword("");
              toast.success("Contraseña actualizada");
            } catch (error) {
              const message = error instanceof Error ? error.message : "No se pudo actualizar la contraseña";
              toast.error(message);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="current-password">Contraseña actual</Label>
            <Input
              id="current-password"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">Nueva contraseña</Label>
            <Input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={changePassword.isPending}>
            {changePassword.isPending ? <Spinner size="sm" /> : null}
            {changePassword.isPending ? "Guardando..." : "Cambiar contraseña"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BusinessSettingsCard({ data }: { data: SettingsResponse }) {
  const updateBusiness = useUpdateBusinessSettings();
  const createAfipTest = useCreateAfipTestTicket();
  const [taxRate, setTaxRate] = useState(String(data.business.taxRate));
  const [arcaCuil, setArcaCuil] = useState(data.business.arcaCuil);
  const [arcaToken, setArcaToken] = useState(data.business.arcaToken);
  const [showArcaToken, setShowArcaToken] = useState(false);
  const [lastAfipTest, setLastAfipTest] = useState<AfipTestTicketResponse | null>(null);

  return (
    <Card className="border-[#d6ebe3] bg-[linear-gradient(145deg,#ffffff,#f4fbf8)] lg:col-span-2">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#dff7ee] text-[#176b52]"><Building2 className="h-5 w-5" /></span>
          <div><p className="text-xs font-medium text-[var(--muted)]">Negocio y facturación</p><CardTitle>Datos fiscales e integración ARCA</CardTitle></div>
        </div>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault();

            try {
              await updateBusiness.mutateAsync({
                taxRate: Number(taxRate || 0),
                arcaCuil,
                arcaToken: arcaToken.trim() || undefined,
              });
              toast.success("Configuración del negocio actualizada");
            } catch (error) {
              const message = error instanceof Error ? error.message : "No se pudieron actualizar los ajustes";
              toast.error(message);
            }
          }}
        >
          <div className="space-y-2 md:col-span-2">
            <Label>Tienda compartida</Label>
            <div className="rounded-[22px] border border-[var(--border)] bg-[var(--background)] px-4 py-3">
              <p className="text-sm font-semibold text-[var(--foreground)]">{data.business.name}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">{data.business.address}</p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tax-rate">Impuestos (%)</Label>
            <Input
              id="tax-rate"
              type="number"
              min="0"
              step="0.1"
              value={taxRate}
              onChange={(event) => setTaxRate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="arca-cuil">ARCA CUIL</Label>
            <Input
              id="arca-cuil"
              value={arcaCuil}
              onChange={(event) => setArcaCuil(event.target.value)}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="arca-token">Token de Afip SDK</Label>
              {data.business.hasArcaToken ? (
                <Badge variant="success" tooltip="La credencial de ARCA está configurada y almacenada de forma segura.">Guardado</Badge>
              ) : (
                <Badge variant="outline" tooltip="Todavía no se guardó una credencial de ARCA para emitir comprobantes fiscales.">Sin configurar</Badge>
              )}
            </div>
            <div className="relative">
              <Input
                id="arca-token"
                type={showArcaToken ? "text" : "password"}
                className="pr-12"
                placeholder="Ingresá el access token de Afip SDK para facturación ARCA"
                value={arcaToken}
                onChange={(event) => setArcaToken(event.target.value)}
              />
              <button
                type="button"
                aria-label={showArcaToken ? "Ocultar token" : "Mostrar token"}
                className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--muted)] transition hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                onClick={() => setShowArcaToken((current) => !current)}
              >
                {showArcaToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-xs text-[var(--muted)]">
              Se usa para emitir tickets fiscales desde ARCA. El token se guarda cifrado y podés mostrarlo u ocultarlo desde este campo.
            </p>
          </div>
          <div className="md:col-span-2 rounded-[24px] border border-[var(--border)] bg-white/65 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-[var(--foreground)]">Validación AFIP SDK</p>
                <p className="text-xs text-[var(--muted)]">
                  Datos oficiales de homologación usados por la prueba: Factura C (`11`), punto de venta
                  `1`, consumidor final (`99` / `0`) y total de {formatCurrency(100)}.
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={createAfipTest.isPending}
                  onClick={async () => {
                    try {
                      const result = await createAfipTest.mutateAsync();
                      setLastAfipTest(result);

                      if (result.fiscalInvoice.pdfUrl) {
                        window.open(result.fiscalInvoice.pdfUrl, "_blank", "noopener,noreferrer");
                      }

                      toast.success(
                        result.environment === "testing"
                          ? "Ticket de prueba emitido en homologación"
                          : "Comprobante emitido en producción",
                      );
                    } catch (error) {
                      const message =
                        error instanceof Error ? error.message : "No se pudo emitir el ticket de prueba";
                      toast.error(message);
                    }
                  }}
                >
                  {createAfipTest.isPending ? <Spinner size="sm" /> : null}
                  {createAfipTest.isPending ? "Emitiendo..." : "Emitir ticket de prueba"}
                </Button>
                <Button type="submit" disabled={updateBusiness.isPending}>
                  {updateBusiness.isPending ? <Spinner size="sm" /> : null}
                  {updateBusiness.isPending ? "Guardando..." : "Guardar datos fiscales"}
                </Button>
              </div>
            </div>

            {lastAfipTest ? (
              <div className="mt-4 rounded-[20px] border border-[var(--border)] bg-[var(--card)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[var(--foreground)]">Último ticket emitido</p>
                    <p className="text-xs text-[var(--muted)]">
                      {formatDateTime(lastAfipTest.issuedAt)} · comprobante{" "}
                      {lastAfipTest.fiscalInvoice.pointOfSale}-{String(lastAfipTest.fiscalInvoice.voucherNumber).padStart(8, "0")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={lastAfipTest.environment === "testing" ? "warning" : "success"}
                      tooltip={
                        lastAfipTest.environment === "testing"
                          ? "El comprobante se emitió en el ambiente de homologación y no tiene validez fiscal."
                          : "El comprobante se emitió en el ambiente productivo con validez fiscal."
                      }
                    >
                      {lastAfipTest.environment === "testing" ? "Homologación" : "Producción"}
                    </Badge>
                    {lastAfipTest.fiscalInvoice.pdfUrl ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          window.open(lastAfipTest.fiscalInvoice.pdfUrl ?? "", "_blank", "noopener,noreferrer");
                        }}
                      >
                        Abrir PDF
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 text-sm text-[var(--foreground)] md:grid-cols-2">
                  <div className="rounded-[18px] bg-white/70 p-3">
                    <p className="text-xs uppercase tracking-[0.18em] text-[var(--muted)]">CAE</p>
                    <p className="mt-1 font-medium">{lastAfipTest.fiscalInvoice.cae}</p>
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Vence {lastAfipTest.fiscalInvoice.caeDueDate}
                    </p>
                  </div>
                  <div className="rounded-[18px] bg-white/70 p-3">
                    <p className="text-xs uppercase tracking-[0.18em] text-[var(--muted)]">Datos usados</p>
                    <p className="mt-1 font-medium">
                      CUIT {lastAfipTest.requestData.cuit} · tipo {lastAfipTest.requestData.voucherType}
                    </p>
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Receptor {lastAfipTest.requestData.documentType}/{lastAfipTest.requestData.documentNumber} ·{" "}
                      {formatCurrency(lastAfipTest.requestData.total)}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default function SettingsPage() {
  const { data, isLoading, isError } = useSettings();

  return (
    <AppShell
      title="Configuración"
      subtitle="Perfil, seguridad y datos fiscales del negocio"
      headerVariant="settings"
      headerBadge="3 secciones"
      headerBadgeTooltip="La configuración está organizada en perfil, seguridad y datos fiscales del negocio."
    >
      <div className="space-y-4">
        {isLoading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
            <Skeleton className="h-72 lg:col-span-2" />
          </div>
        ) : data ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <ProfileCard key={`${data.profile.id}-${data.profile.email}`} data={data} />
            <PasswordCard />
            <BusinessSettingsCard key={`${data.business.id}-${data.business.updatedAt}`} data={data} />
          </div>
        ) : null}

        {isError ? (
          <Card>
            <CardContent className="p-4 text-sm text-[var(--danger)]">
              No se pudo cargar la configuración.
            </CardContent>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
