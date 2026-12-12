"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCashRegisterOverview, useCloseCashRegister, useOpenCashRegister } from "@/lib/hooks/use-cash-register";

export function EmployeeCash() {
  const overview = useCashRegisterOverview();
  const open = useOpenCashRegister();
  const close = useCloseCashRegister();
  const [amount, setAmount] = useState("");
  const session = overview.data?.currentSession;
  return <AppShell title="Caja">
    {overview.isLoading ? <p>Consultando estado…</p> : overview.isError ? <Button onClick={() => overview.refetch()}>Reintentar consulta</Button> :
      <form className="max-w-md space-y-4 rounded-xl border bg-white p-5" onSubmit={async e => {
        e.preventDefault();
        try {
          if (session) await close.mutateAsync({ sessionId: session.id, payload: { actualCash: Number(amount) } });
          else await open.mutateAsync({ openingCash: Number(amount) });
          setAmount("");
          toast.success(session ? "Caja cerrada" : "Caja abierta");
        } catch (error) { toast.error(error instanceof Error ? error.message : "No se pudo actualizar la caja"); }
      }}>
        <h2>Caja {session ? "abierta" : "cerrada"}</h2>
        <label htmlFor="cash-count">{session ? "Efectivo contado" : "Efectivo inicial"}</label>
        <Input id="cash-count" type="number" min="0" step="0.01" required={Boolean(session)} value={amount} onChange={e => setAmount(e.target.value)} />
        <Button disabled={open.isPending || close.isPending || overview.isFetching}>{session ? "Cerrar caja" : "Abrir caja"}</Button>
      </form>}
  </AppShell>;
}
