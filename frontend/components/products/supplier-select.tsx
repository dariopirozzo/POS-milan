"use client";

import { useQuery } from "@tanstack/react-query";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { getSuppliers } from "@/lib/api/suppliers";

type SupplierSelectProps = {
  id: string;
  supplierId?: string | null;
  supplier?: string;
  onChange: (value: { supplierId: string | null; supplier: string }) => void;
};

export function SupplierSelect({
  id,
  supplierId,
  supplier,
  onChange,
}: SupplierSelectProps) {
  const query = useQuery({
    queryKey: ["suppliers"],
    queryFn: ({ signal }) => getSuppliers(signal),
  });
  const suppliers = query.data ?? [];
  const options = suppliers.filter(
    (item) => !item.inactive || item.id === supplierId,
  );
  const value = supplierId || (supplier ? "legacy" : "");
  const missing = supplierId && !options.some((item) => item.id === supplierId);

  return (
    <div className="space-y-2">
      <Select
        id={id}
        value={value}
        disabled={query.isPending || query.isError}
        onChange={(event) => {
          const selected = suppliers.find(
            (item) => item.id === event.target.value,
          );
          onChange({
            supplierId: selected?.id ?? null,
            supplier: selected?.name ?? "",
          });
        }}
      >
        <option value="">
          {query.isPending ? "Cargando proveedores…" : "Sin proveedor"}
        </option>
        {!supplierId && supplier ? (
          <option value="legacy" disabled>
            {supplier} (actual)
          </option>
        ) : null}
        {missing ? (
          <option value={supplierId} disabled>
            {supplier || "Proveedor asignado"} (actual)
          </option>
        ) : null}
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
            {item.documentNumber ? ` · ${item.documentNumber}` : ""}
            {item.inactive ? " (inactivo)" : ""}
          </option>
        ))}
      </Select>
      {query.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-[var(--danger)]"
        >
          <span>
            No se pudieron cargar los proveedores. Podés guardar el producto sin
            seleccionar uno.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : !query.isPending && options.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">
          Todavía no hay proveedores activos para elegir.
        </p>
      ) : null}
    </div>
  );
}
