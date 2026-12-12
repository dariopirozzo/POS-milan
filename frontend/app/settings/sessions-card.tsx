"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { CheckCircle2, Clock3, LogOut, Monitor, MonitorSmartphone, Pencil, RefreshCw, Smartphone, Tablet } from "lucide-react";
import { toast } from "sonner";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest } from "@/lib/api/client";

type Session = {
  id: string;
  user: string;
  role: "admin" | "employee";
  device: string;
  browserCode: string | null;
  browserName: string | null;
  section: string;
  current: boolean;
  online: boolean;
  connectedAt: string;
  lastSeen: string;
};

const time = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});
const queryKey = ["admin-sessions"];

export function SessionsCard() {
  const [target, setTarget] = useState<Session | null>(null);
  const [editing, setEditing] = useState<Session | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const client = useQueryClient();
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiRequest("/auth/sessions/" + id + "/label", { method: "PATCH", body: { name } }),
    onSuccess: () => {
      setEditing(null);
      toast.success("Nombre del equipo actualizado");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  const sessions = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest<Session[]>("/auth/sessions", { signal }),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const close = useMutation({
    mutationFn: (id: string) => apiRequest("/auth/sessions/" + id, { method: "DELETE" }),
    onSuccess: () => {
      setTarget(null);
      toast.success("Sesión cerrada");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });

  const rows = [...(sessions.data ?? [])].sort((a, b) =>
    Number(b.current) - Number(a.current) || Number(b.online) - Number(a.online),
  );
  const older = rows.filter(row => !row.browserCode && !row.current && !row.online);
  const identified = rows.filter(row => row.browserCode || row.current || row.online);
  const visible = showOlder ? [...identified, ...older] : identified;
  const online = rows.filter(row => row.online).length;
  const grid = "grid items-center gap-3 @[680px]:grid-cols-[1.15fr_1fr_1.25fr_7rem]";

  return (
    <Card className="@container lg:col-span-2">
      <CardHeader className="flex-row items-center justify-between gap-2 p-4 @[680px]:p-6">
        <div className="flex items-center gap-3">
          <span className="hidden rounded-xl bg-[var(--eucalyptus-soft)] p-2.5 text-[var(--success)] @[360px]:block">
            <MonitorSmartphone className="h-5 w-5" />
          </span>
          <div>
            <CardTitle>Sesiones activas</CardTitle>
            <p className="mt-1 text-xs text-[var(--muted)]" aria-live="polite">
              {sessions.data && !sessions.isError
                ? `${online} en línea · ${identified.length - online} sin señal reciente`
                : sessions.isPending ? "Consultando dispositivos…" : "Sin actualizar"}
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" aria-label="Actualizar sesiones" onClick={() => sessions.refetch()} disabled={sessions.isFetching}>
          <RefreshCw className={`h-4 w-4 ${sessions.isFetching ? "motion-safe:animate-spin" : ""}`} />
          <span className="hidden @[450px]:inline">Actualizar</span>
        </Button>
      </CardHeader>
      <CardContent className="px-3 pb-4 sm:px-4 sm:pb-5 @[680px]:px-6">
        {sessions.isError && <p className="mb-3 text-sm text-[var(--danger)]" role="alert">No se pudieron actualizar las sesiones.</p>}
        <div className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border">
          <div aria-hidden="true" className={`${grid} hidden bg-[var(--background)] px-4 py-3 text-[0.65rem] font-bold uppercase tracking-widest text-[var(--muted)] @[680px]:grid`}>
            <span>Usuario y equipo</span><span>Actividad</span><span>Conexión</span><span className="text-center">Acción</span>
          </div>
          {visible.map(row => {
            const section = NAV_ITEMS.find(item => item.href === row.section)?.label ?? "Sin informar";
            const Device = /iPad/.test(row.device) ? Tablet : /Android|iPhone/.test(row.device) ? Smartphone : Monitor;
            return (
              <article key={row.id} className={`${grid} grid-cols-1 p-4 text-sm @[410px]:grid-cols-2 ${row.current ? "bg-[#f6faf8]" : "hover:bg-[#fcfaf8]"}`}>
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`shrink-0 rounded-xl p-2 ${row.current ? "bg-[var(--eucalyptus-soft)] text-[var(--success)]" : "bg-[var(--coffee-soft)] text-[var(--primary)]"}`}>
                    <Device className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold [overflow-wrap:anywhere]">{row.user}</p>
                    <p className="text-xs text-[var(--muted)]">{row.role === "admin" ? "Administrador" : "Vendedor"}</p>
                    <p className="text-xs text-[var(--muted)]">{row.device}</p>
                    {row.browserCode ? (
                      <button type="button" onClick={() => setEditing(row)}
                        aria-label={`Editar nombre del equipo ${row.browserCode}`}
                        className="mt-1 inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-md text-left text-xs font-semibold text-[var(--primary)] hover:underline">
                        {row.browserName && <span className="[overflow-wrap:anywhere]">{row.browserName}</span>}
                        <span className="inline-flex items-center gap-1.5">
                          <span className="rounded bg-[var(--coffee-soft)] px-1.5 py-0.5 font-mono text-[0.65rem]">{row.browserCode}</span>
                          <Pencil className="size-3" />
                        </span>
                      </button>
                    ) : <p className="text-xs text-[var(--muted)]">Sin identificar</p>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 @[410px]:flex-col @[410px]:items-start @[410px]:gap-1">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${row.online ? "bg-[#dcefe5] text-[var(--success)]" : "bg-[#f1ede8] text-[var(--muted)]"}`}>
                    <span className="size-1.5 rounded-full bg-current" />
                    {row.online ? "En línea" : "Sin señal reciente"}
                  </span>
                  <p className="text-xs text-[var(--muted)]"><span className="sr-only">Última sección · </span>{section}</p>
                </div>
                <dl className="grid w-fit grid-cols-[auto_auto] gap-x-2 gap-y-1 text-xs tabular-nums">
                  <dt className="text-[var(--muted)]">Ingreso</dt>
                  <dd className="font-semibold">{time.format(new Date(row.connectedAt))}</dd>
                  <dt className="text-[var(--muted)]">Señal</dt>
                  <dd>{time.format(new Date(row.lastSeen))}</dd>
                </dl>
                <div className="flex @[680px]:justify-center">
                  {row.current ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
                      <CheckCircle2 className="size-4" /> Esta sesión
                    </span>
                  ) : (
                    <Button variant="outline" size="sm" className="gap-1.5 border-[#ecd2cf] px-2.5 text-[var(--danger)] shadow-none hover:bg-[#fff4f2]"
                      disabled={close.isPending} onClick={() => setTarget(row)}>
                      <LogOut className="size-3.5" /> Cerrar sesión
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {older.length > 0 && (
          <button type="button" aria-expanded={showOlder} onClick={() => setShowOlder(!showOlder)}
            className="mt-3 text-left text-xs font-semibold text-[var(--primary)] hover:underline">
            {showOlder ? "Ocultar" : "Ver"} sesiones anteriores sin identificar y sin señal ({older.length})
          </button>
        )}
        <p className="mt-3 flex items-start gap-2 text-xs text-[var(--muted)]">
          <Clock3 className="mt-0.5 size-3.5 shrink-0" />
          Hora argentina · Actualización cada 15 s. Las sesiones sin señal siguen abiertas hasta que se cierren o venzan.
        </p>
      </CardContent>
      {editing && (
        <Modal label="Nombre del equipo" onClose={() => !rename.isPending && setEditing(null)}>
          <ModalPanel className="max-w-md p-6">
            <form className="space-y-4" onSubmit={event => {
              event.preventDefault();
              const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
              rename.mutate({ id: editing.id, name });
            }}>
              <div>
                <h2 className="text-xl font-bold">Nombre del equipo</h2>
                <p className="text-sm text-[var(--muted)]">{editing.device} · {editing.browserCode}</p>
              </div>
              <Input name="name" aria-label="Nombre del equipo" placeholder="Ej. Caja 1" maxLength={40}
                defaultValue={editing.browserName ?? ""} autoComplete="off" disabled={rename.isPending} />
              <p className="text-sm text-[var(--muted)]">
                El nombre identifica este perfil del navegador para todos los usuarios del negocio. Dejalo vacío para quitarlo.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={rename.isPending} onClick={() => setEditing(null)}>Cancelar</Button>
                <Button type="submit" variant="success" disabled={rename.isPending}>Guardar</Button>
              </div>
            </form>
          </ModalPanel>
        </Modal>
      )}
      {target && (
        <Modal label="Cerrar sesión remota" onClose={() => !close.isPending && setTarget(null)}>
          <ModalPanel className="max-w-md space-y-4 p-6">
            <h2 className="text-xl font-bold">¿Cerrar la sesión de {target.user}?</h2>
            <div className="rounded-xl bg-[var(--background)] p-4 text-sm">
              <p className="font-semibold">{target.device}</p>
              {target.browserCode && <p>{target.browserName || "Equipo"} · {target.browserCode}</p>}
              <p>Ingreso · {time.format(new Date(target.connectedAt))}</p>
              <p>Última sección · {NAV_ITEMS.find(item => item.href === target.section)?.label ?? "Sin informar"}</p>
            </div>
            <p className="text-sm text-[var(--muted)]">Se pedirá iniciar sesión de nuevo en ese dispositivo. La caja y las demás sesiones seguirán abiertas.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={close.isPending} onClick={() => setTarget(null)}>Cancelar</Button>
              <Button variant="destructive" disabled={close.isPending} onClick={() => close.mutate(target.id)}>
                {close.isPending ? "Cerrando…" : "Cerrar sesión"}
              </Button>
            </div>
          </ModalPanel>
        </Modal>
      )}
    </Card>
  );
}
