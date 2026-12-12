"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, ShieldCheck, UserRoundPlus, UserRoundCheck, UserRoundX, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";

type Employee = { id: string; name: string; identifier: string; enabled: boolean };
type Action = { kind: "create"; employee?: never } | { employee: Employee; kind: "password" | "access" };
const path = "/settings/employees";
const queryKey = ["admin-employees"];

function EmployeeDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const client = useQueryClient();
  const [username, setUsername] = useState("");
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { employee, kind } = action;
  const creating = kind === "create";
  const changing = kind !== "access";
  const identifier = username.trim().toLowerCase();
  const invalidName = creating && !/^[a-z0-9._-]+$/.test(identifier);
  const disabling = !changing && employee.enabled;
  const Icon = creating ? UserRoundPlus : changing ? KeyRound : disabling ? UserRoundX : UserRoundCheck;
  const title = creating ? "Crear vendedor" : changing ? "Cambiar contraseña" : disabling ? "Deshabilitar acceso" : "Habilitar acceso";
  const problem = password.trim().length < 8 ? "Ingresá al menos 8 caracteres."
    : new TextEncoder().encode(password).length > 72 ? "La contraseña es demasiado larga. Usá menos caracteres."
    : password !== confirmation ? "Las contraseñas no coinciden." : "";

  const invalid = invalidName || (changing && !!problem);

  async function save() {
    if (saving || invalid) return;
    setSaving(true);
    setError("");
    try {
      if (creating) {
        await apiRequest(path, { method: "POST", body: { username: identifier, password } });
        toast.success(`Vendedor ${identifier} creado`);
      } else {
        await apiRequest(path + "/" + employee.id, {
          method: "PATCH",
          body: changing ? { password } : { enabled: !employee.enabled },
        });
        toast.success(changing ? "Contraseña actualizada" : disabling ? "Acceso deshabilitado" : "Acceso habilitado");
        void client.invalidateQueries({ queryKey: ["admin-sessions"] });
      }
      onClose();
      void client.invalidateQueries({ queryKey });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el cambio.");
      setSaving(false);
    }
  }

  return (
    <Modal label={title} onClose={() => !saving && onClose()}>
      <ModalPanel className="max-w-md p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className={`rounded-xl p-2.5 ${disabling ? "bg-[var(--peach-soft)] text-[var(--danger)]" : "bg-[var(--eucalyptus-soft)] text-[var(--success)]"}`}>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="text-sm text-[var(--muted)]">{creating ? "Nueva cuenta de acceso" : employee.identifier}</p>
          </div>
          <Button aria-label="Cerrar" variant="ghost" size="icon" disabled={saving} onClick={onClose}><X className="size-5" /></Button>
        </div>
        <form className="mt-5 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
          {changing && (
            <>
              {creating ? (
                <div className="space-y-2">
                  <Label htmlFor="employee-username">Nombre de usuario</Label>
                  <Input id="employee-username" autoComplete="off" autoCapitalize="none" spellCheck={false}
                    maxLength={254} placeholder="Ej. caja.01" required disabled={saving} value={username}
                    onChange={event => { setUsername(event.target.value); setError(""); }} />
                  <p className={`text-xs [overflow-wrap:anywhere] ${username && invalidName ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                    {username && invalidName ? "Usá letras de la a a la z, números, puntos o guiones, sin espacios."
                      : identifier ? `Ingresará como ${identifier}` : "Se guardará en minúsculas."}
                  </p>
                </div>
              ) : <input type="hidden" autoComplete="username" value={employee.identifier} />}
              <div className="space-y-2">
                <Label htmlFor="employee-key">Nueva contraseña</Label>
                <div className="relative">
                  <Input id="employee-key" className="pr-12" autoComplete="new-password" type={visible ? "text" : "password"}
                    placeholder="Mínimo 8 caracteres" value={password} required disabled={saving}
                    onChange={event => { setPassword(event.target.value); setError(""); }} />
                  <Button type="button" size="icon" variant="ghost" className="absolute right-1 top-0.5"
                    aria-label={visible ? "Ocultar contraseñas" : "Mostrar contraseñas"} onClick={() => setVisible(!visible)}>
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="employee-confirm">Confirmar contraseña</Label>
                <Input id="employee-confirm" type={visible ? "text" : "password"} autoComplete="new-password"
                  placeholder="Repetí la nueva contraseña" value={confirmation} required disabled={saving}
                  onChange={event => { setConfirmation(event.target.value); setError(""); }} />
                {problem && (confirmation || password.length >= 8) && <p role="alert" className="text-sm text-[var(--danger)]">{problem}</p>}
              </div>
            </>
          )}
          <p className="flex gap-2 rounded-xl bg-[var(--background)] p-3 text-sm text-[var(--muted)]">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            {creating ? "La cuenta quedará habilitada con permisos de vendedor." : changing ? employee.enabled
              ? "Se cerrarán todas las sesiones de este vendedor. Para volver a ingresar necesitará la nueva contraseña."
              : "La cuenta seguirá deshabilitada. Cuando la habilites, el vendedor usará la nueva contraseña."
              : disabling ? "Se cerrarán todas las sesiones de este vendedor y se bloquearán nuevos ingresos. La caja seguirá abierta."
              : "El vendedor podrá volver a ingresar con su contraseña actual. Las sesiones anteriores seguirán cerradas."}
          </p>
          {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant={disabling ? "destructive" : "success"} disabled={saving || invalid}>
              {saving ? "Guardando…" : creating ? title : changing ? "Guardar contraseña" : title}
            </Button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
}

export function EmployeesCard() {
  const [action, setAction] = useState<Action | null>(null);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey, queryFn: ({ signal }) => apiRequest<Employee[]>(path, { signal }), refetchOnWindowFocus: true,
  });
  return (
    <Card className="@container lg:col-span-2">
      <CardHeader className="flex-row flex-wrap items-center gap-3 p-4 @[680px]:p-6">
        <span className="rounded-xl bg-[var(--coffee-soft)] p-2.5 text-[var(--primary)]"><UsersRound className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <CardTitle>Acceso de vendedores</CardTitle>
          <p className="mt-1 text-xs text-[var(--muted)]">Administrá quién puede ingresar y cambiá las contraseñas.</p>
        </div>
        <Button variant="success" className="w-full @[560px]:w-auto" onClick={() => setAction({ kind: "create" })}>
          <UserRoundPlus className="size-4" /> Crear vendedor
        </Button>
      </CardHeader>
      <CardContent className="px-3 pb-4 sm:px-4 sm:pb-5 @[680px]:px-6">
        {isPending && <Skeleton className="h-20 rounded-2xl" />}
        {isError && <p role="alert" className="text-sm">No se pudieron actualizar los vendedores. <Button variant="outline" size="sm" onClick={() => refetch()}>Reintentar</Button></p>}
        {data?.length === 0 && <p className="text-sm text-[var(--muted)]">Todavía no hay cuentas de vendedor.</p>}
        {!!data?.length && <div className="divide-y overflow-hidden rounded-2xl border">
          {data.map(employee => (
            <article key={employee.id} className="flex flex-col gap-4 p-3 @[680px]:flex-row @[680px]:items-center @[680px]:p-4">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] font-bold text-[var(--primary-strong)]">
                  {employee.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className="text-sm font-bold">{employee.identifier}</p>
                  <p className="text-xs text-[var(--muted)]">{employee.name === employee.identifier ? "Vendedor" : employee.name}</p>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${employee.enabled ? "bg-[#dcefe5] text-[var(--success)]" : "bg-[var(--peach-soft)] text-[var(--danger)]"}`}>
                  <span className="size-1.5 rounded-full bg-current" />{employee.enabled ? "Habilitado" : "Deshabilitado"}
                </span>
              </div>
              <div className="flex flex-col gap-2 @[390px]:flex-row @[390px]:justify-end">
                <Button variant="outline" size="sm" className="border-[var(--border)] shadow-none" onClick={() => setAction({ employee, kind: "password" })}>
                  <KeyRound className="size-4" /> Cambiar contraseña
                </Button>
                <Button variant={employee.enabled ? "outline" : "success"} size="sm"
                  className={employee.enabled ? "border-[#ecd2cf] text-[var(--danger)] shadow-none hover:bg-[#fff4f2]" : ""}
                  onClick={() => setAction({ employee, kind: "access" })}>
                  {employee.enabled ? <><UserRoundX className="size-4" /> Deshabilitar</> : <><UserRoundCheck className="size-4" /> Habilitar</>}
                </Button>
              </div>
            </article>
          ))}
        </div>}
      </CardContent>
      {action && <EmployeeDialog action={action} onClose={() => setAction(null)} />}
    </Card>
  );
}
