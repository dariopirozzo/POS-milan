"use client";
import { excelFields } from "@/lib/excel";

import { useState } from "react";
import { Building2, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  useChangePassword,
  useCreateAfipTestTicket,
  useDiagnoseArca,
  useSettings,
  useUpdateBusinessSettings,
  useUpdateProfile,
} from "@/lib/hooks/use-settings";
import type { SettingsResponse } from "@/lib/api";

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
  const diagnostic = useDiagnoseArca();
  const [testReference, setTestReference] = useState<string | null>(null);
  const isHomologation = data.business.arcaEnvironment === "homologation";
  const [taxRate, setTaxRate] = useState(String(data.business.taxRate));
  const [arcaCuil, setArcaCuil] = useState(data.business.arcaCuil);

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
                arcaCuil: arcaCuil.trim() || undefined,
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
            <Label htmlFor="arca-cuil">CUIT emisor</Label>
            <Input
              id="arca-cuil"
              value={arcaCuil}
              onChange={(event) => setArcaCuil(event.target.value)}
            />
          </div>
          <div className="space-y-3 rounded-[24px] border border-[var(--border)] bg-white/65 p-4 md:col-span-2">
            <p className="text-sm font-medium">
              Conexión directa con ARCA · {isHomologation ? "Homologación" : "Producción"}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="outline" disabled={diagnostic.isPending} onClick={async () => {
                try {
                  await diagnostic.mutateAsync();
                  toast.success("ARCA confirmó la conexión autenticada");
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Falló el diagnóstico de ARCA");
                }
              }}>
                {diagnostic.isPending ? <Spinner size="sm" /> : null}
                Verificar conexión
              </Button>
              {isHomologation && data.profile.role === "admin" ? (
                <Button type="button" variant="outline" disabled={createAfipTest.isPending} onClick={async () => {
                  const storageKey = `arca-test-reference:${data.business.id}`;
                  const reference = testReference ?? sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
                  setTestReference(reference);
                  sessionStorage.setItem(storageKey, reference);
                  try {
                    await createAfipTest.mutateAsync(reference);
                    sessionStorage.removeItem(storageKey);
                    setTestReference(null);
                    toast.success("Comprobante emitido en homologación");
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Falló la emisión en homologación");
                  }
                }}>
                  {createAfipTest.isPending ? <Spinner size="sm" /> : null}
                  Emitir prueba de $100
                </Button>
              ) : null}
              <Button type="submit" disabled={updateBusiness.isPending}>
                {updateBusiness.isPending ? <Spinner size="sm" /> : null}
                Guardar datos fiscales
              </Button>
            </div>
            {diagnostic.data ? (
              <p className="text-sm">
                CUIT {diagnostic.data.cuit} · {diagnostic.data.pointOfSale
                  ? `Punto ${diagnostic.data.pointOfSale}`
                  : `Puntos disponibles ${diagnostic.data.activePoints.join(", ") || "ninguno"}`} ·
                Certificado vigente hasta {new Date(diagnostic.data.certificateExpiresAt).toLocaleDateString("es-AR")}
              </p>
            ) : null}
            {createAfipTest.data ? (
              <p className="text-sm">
                Comprobante {createAfipTest.data.fiscalInvoice.pointOfSale}-
                {String(createAfipTest.data.fiscalInvoice.voucherNumber).padStart(8, "0")} ·
                CAE {createAfipTest.data.fiscalInvoice.cae} · Vence {createAfipTest.data.fiscalInvoice.caeDueDate}
              </p>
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
      excelExport={{
        fileName: "configuracion",
        disabled: !data || isLoading || isError,
        sheets: () =>
          data
            ? [
                excelFields("Negocio", {
                  Nombre: data.business.name,
                  Dirección: data.business.address,
                  "Tasa IVA": data.business.taxRate,
                  "CUIT ARCA": data.business.arcaCuil,
                  "Entorno ARCA": data.business.arcaEnvironment,
                }),
                excelFields("Perfil", {
                  Nombre: data.profile.name,
                  Email: data.profile.email,
                }),
              ]
            : [],
      }}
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
