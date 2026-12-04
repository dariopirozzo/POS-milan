"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalPanel } from "@/components/ui/modal";
import { ApiError } from "@/lib/api/client";
import {
  applyProductPriceUpdate,
  isSaphirusProduct,
  matchesBarcode,
  previewProductPriceUpdate,
  type PriceUpdateRow,
} from "@/lib/api/products";
import type { Product } from "@/lib/api/types";
import { formatCurrency, matchesSearchTokens } from "@/lib/utils";

export function PriceUpdateModal({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [saphirusOnly, setSaphirusOnly] = useState(false);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set<string>());
  const [percentageInput, setPercentageInput] = useState("");
  const [rows, setRows] = useState<PriceUpdateRow[] | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const preview = useMutation({ mutationFn: previewProductPriceUpdate });
  const apply = useMutation({ mutationFn: applyProductPriceUpdate });
  const pending = preview.isPending || apply.isPending;
  const selected = products.filter(({ id }) => selectedIds.has(id));
  const visible = products.filter((product) => {
    if (saphirusOnly && !isSaphirusProduct(product)) return false;
    if (selectedOnly && !selectedIds.has(product.id)) return false;
    return matchesBarcode(product, search) || matchesSearchTokens(search, product.name, product.supplier ?? "", product.category ?? "");
  });
  const normalizedPercentage = percentageInput.trim().replace(",", ".");
  const percentage = Number(normalizedPercentage);
  const validPercentage = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalizedPercentage)
    && Number.isFinite(percentage) && percentage >= -100 && percentage !== 0;
  const displayedPercentage = normalizedPercentage.replace(/^\+/, "").replace(".", ",");
  const changeCount = rows?.filter(({ currentPrice, newPrice }) => currentPrice !== newPrice).length ?? 0;

  function toggleProduct(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleError(error: unknown) {
    setErrorMessage(error instanceof Error ? error.message : "No se pudo completar la actualización.");
    if (error instanceof ApiError && error.status === 409) {
      setRows(null);
      await queryClient.invalidateQueries({ queryKey: ["products"] });
    }
  }

  async function showPreview() {
    if (pending || !validPercentage || !selected.length) return;
    setErrorMessage("");
    try {
      setRows(await preview.mutateAsync({ productIds: selected.map(({ id }) => id), percentage }));
    } catch (error) {
      await handleError(error);
    }
  }

  async function confirmUpdate() {
    if (pending || !rows || !changeCount) return;
    setErrorMessage("");
    try {
      const { updatedCount } = await apply.mutateAsync({
        percentage,
        products: rows.map(({ productId, currentPrice }) => ({ productId, currentPrice })),
      });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      onClose();
      toast.success(updatedCount === 1 ? "Se actualizó 1 precio" : `Se actualizaron ${updatedCount} precios`);
    } catch (error) {
      await handleError(error);
    }
  }

  return (
    <Modal label="Actualizador de listas" onClose={() => { if (!pending) onClose(); }}>
      <ModalPanel className="max-w-3xl">
        <div className="border-b border-[var(--border)] p-4 sm:p-5">
          <h2 className="text-xl font-semibold">Actualizador de listas</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Actualizá el precio unitario del catálogo que se usa en el POS y en Clientes Saphirus.
          </p>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {rows ? (
            <>
              <h3 className="font-semibold">Vista previa del ajuste ({percentage > 0 ? "+" : ""}{displayedPercentage} %)</h3>
              <div className="max-h-[45vh] overflow-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[var(--peach-soft)]">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left">Producto</th>
                      <th scope="col" className="px-3 py-2 text-right">Actual</th>
                      <th scope="col" className="px-3 py-2 text-right">Nuevo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {rows.map(({ productId, name, currentPrice, newPrice }) => (
                      <tr key={productId}>
                        <th scope="row" className="px-3 py-2 text-left font-medium">{name}</th>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatCurrency(currentPrice)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(newPrice)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!changeCount && <p className="text-sm text-[var(--muted)]">Con este ajuste, los precios quedan iguales.</p>}
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
                <div className="space-y-2">
                  <Label htmlFor="price-update-search">Buscar producto</Label>
                  <Input id="price-update-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre, código o proveedor" disabled={pending} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="price-update-percentage">Ajuste (%)</Label>
                  <Input id="price-update-percentage" inputMode="decimal" value={percentageInput} onChange={(event) => setPercentageInput(event.target.value)} placeholder="Ej. 4" disabled={pending} aria-invalid={Boolean(percentageInput) && !validPercentage} />
                </div>
              </div>
              {percentageInput && !validPercentage && (
                <p className="text-sm text-[var(--danger)]">Ingresá un porcentaje distinto de cero, desde −100 %.</p>
              )}
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={saphirusOnly} onChange={(event) => setSaphirusOnly(event.target.checked)} disabled={pending} />
                  Solo Saphirus
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={selectedOnly} onChange={(event) => setSelectedOnly(event.target.checked)} disabled={pending} />
                  Solo seleccionados
                </label>
              </div>
              <div className="max-h-[40vh] overflow-auto rounded-xl border border-[var(--border)]">
                {visible.length ? (
                  <ul className="divide-y divide-[var(--border)]">
                    {visible.map((product) => (
                      <li key={product.id}>
                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-[var(--peach-soft)]">
                          <input type="checkbox" checked={selectedIds.has(product.id)} onChange={() => toggleProduct(product.id)} disabled={pending} />
                          <span className="min-w-0 flex-1">
                            {product.name}
                            {product.barcode && <span className="block text-xs text-[var(--muted)]">{product.barcode}</span>}
                          </span>
                          <span className="whitespace-nowrap tabular-nums">{formatCurrency(product.price)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-3 text-sm text-[var(--muted)]">No hay productos que coincidan con los filtros.</p>
                )}
              </div>
            </>
          )}
          {errorMessage && <p role="alert" className="text-sm text-[var(--danger)]">{errorMessage}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] p-4 sm:p-5">
          <span className="text-sm text-[var(--muted)]" aria-live="polite">
            {rows ? `${changeCount} de ${rows.length} precios cambiarán` : `Seleccionados: ${selected.length}`}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={() => {
              if (rows) {
                setRows(null);
                setErrorMessage("");
              } else onClose();
            }}>
              {rows ? "Volver" : "Cancelar"}
            </Button>
            {rows ? (
              <Button type="button" disabled={pending || !changeCount} onClick={confirmUpdate}>
                {apply.isPending ? "Actualizando…" : "Confirmar ajuste"}
              </Button>
            ) : (
              <Button type="button" disabled={pending || !validPercentage || !selected.length} onClick={showPreview}>
                {preview.isPending ? "Calculando…" : "Ver vista previa"}
              </Button>
            )}
          </div>
        </div>
      </ModalPanel>
    </Modal>
  );
}
