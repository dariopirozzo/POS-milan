"use client";

import { useState } from "react";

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
import { Select } from "@/components/ui/select";
import type { CreateProductInput, VatTreatment } from "@/lib/api";

type ProductFormProps = {
  onSubmit: (payload: CreateProductInput) => Promise<void>;
  isLoading?: boolean;
  initialValues?: CreateProductInput;
  mode?: "create" | "edit";
};

const VAT_OPTIONS = [0, 2.5, 5, 10.5, 21, 27] as const;

const INITIAL_VALUES: CreateProductInput = {
  name: "",
  barcode: "",
  price: 0,
  cost: 0,
  stock: 0,
  category: "general",
  supplier: "",
  minimumStock: 10,
};

export function ProductForm({
  onSubmit,
  isLoading,
  initialValues,
  mode = "create",
}: ProductFormProps) {
  const [values, setValues] = useState<CreateProductInput>(initialValues ?? INITIAL_VALUES);
  const [stockAdjustment, setStockAdjustment] = useState(0);
  const [stockError, setStockError] = useState("");
  const isEditMode = mode === "edit";
  const finalStock = isEditMode ? values.stock + stockAdjustment : values.stock;

  const handleChange = <K extends keyof CreateProductInput>(
    key: K,
    value: CreateProductInput[K],
  ) => {
    setValues((previous) => ({ ...previous, [key]: value }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isEditMode && finalStock < 0) {
      setStockError("El ajuste no puede dejar el stock final por debajo de 0.");
      return;
    }

    setStockError("");

    await onSubmit({
      ...values,
      stock: finalStock,
    });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="overflow-hidden">
        <CardHeader className="relative">
          <div className="absolute inset-x-0 top-0 h-1.5 bg-[linear-gradient(90deg,#00BFA5_0%,#455A64_100%)]" />
          <CardDescription>{isEditMode ? "Actualización de catálogo" : "Alta de catálogo"}</CardDescription>
          <CardTitle className="text-3xl">{isEditMode ? "Editar producto" : "Crear producto"}</CardTitle>
          <p className="text-sm text-[var(--muted)]">
            {isEditMode
              ? "Actualizá datos y ajustá el stock hacia arriba o hacia abajo sin perder el control del catálogo."
              : "Cargá precio, proveedor y stock. El código de barras es opcional para que también existan ítems manuales en el catálogo."}
          </p>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={handleSubmit}>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="name">Nombre</Label>
              <Input
                id="name"
                required
                placeholder="Agua con gas"
                value={values.name}
                onChange={(event) => handleChange("name", event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="barcode">Código de barras</Label>
              <Input
                id="barcode"
                placeholder="Opcional"
                value={values.barcode ?? ""}
                onChange={(event) => handleChange("barcode", event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="category">Categoría</Label>
              <Select
                id="category"
                value={values.category}
                onChange={(event) => handleChange("category", event.target.value)}
              >
                <option value="general">General</option>
                <option value="beverages">Bebidas</option>
                <option value="snacks">Snacks</option>
                <option value="cleaning">Limpieza</option>
                <option value="services">Servicios</option>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="price">Precio</Label>
              <Input
                id="price"
                type="number"
                min="0"
                step="0.01"
                required
                value={values.price}
                onChange={(event) => handleChange("price", Number(event.target.value))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cost">Costo</Label>
              <Input
                id="cost"
                type="number"
                min="0"
                step="0.01"
                required
                value={values.cost}
                onChange={(event) => handleChange("cost", Number(event.target.value))}
              />
            </div>

            {isEditMode ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="current-stock">Stock actual</Label>
                  <Input id="current-stock" value={String(values.stock)} readOnly />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="stock-adjustment">Ajuste de stock</Label>
                  <Input
                    id="stock-adjustment"
                    type="number"
                    step="1"
                    value={stockAdjustment}
                    onChange={(event) => {
                      setStockAdjustment(Number(event.target.value));
                      setStockError("");
                    }}
                  />
                  <p className="text-xs text-[var(--muted)]">
                    Usá valores positivos para sumar y negativos para retirar. Stock final:{" "}
                    <span className="font-semibold text-[var(--foreground)]">{finalStock}</span>
                  </p>
                  {stockError ? <p className="text-xs text-[var(--danger)]">{stockError}</p> : null}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="stock">Stock</Label>
                <Input
                  id="stock"
                  type="number"
                  min="0"
                  required
                  value={values.stock}
                  onChange={(event) => handleChange("stock", Number(event.target.value))}
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="minimum-stock">Stock mínimo</Label>
              <Input
                id="minimum-stock"
                type="number"
                min="0"
                value={values.minimumStock}
                onChange={(event) => handleChange("minimumStock", Number(event.target.value))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="vat-treatment">IVA del producto</Label>
              <Select id="vat-treatment" value={values.vatTreatment ?? ""} onChange={(event) => {
                const value = event.target.value;
                const treatment = value === "exempt" || value === "untaxed" ? value : value ? Number(value) as VatTreatment : null;
                handleChange("vatTreatment", treatment);
              }}>
                <option value="">Usar tasa general del negocio</option>
                {VAT_OPTIONS.map((rate) => <option key={rate} value={rate}>{rate}%</option>)}
                <option value="exempt">Exento</option>
                <option value="untaxed">No gravado</option>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="supplier">Proveedor</Label>
              <Input
                id="supplier"
                placeholder="Opcional"
                value={values.supplier}
                onChange={(event) => handleChange("supplier", event.target.value)}
              />
            </div>

            <div className="md:col-span-2 flex justify-end">
              <Button type="submit" disabled={isLoading}>
                {isLoading ? "Guardando..." : isEditMode ? "Guardar cambios" : "Guardar producto"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardDescription>Consejos</CardDescription>
          <CardTitle className="text-2xl">Antes de guardar</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-[24px] border border-[var(--border)] bg-white/78 p-4">
            <p className="text-sm font-semibold text-[var(--foreground)]">Código opcional</p>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Útil para productos personalizados o artículos vendidos manualmente en caja.
            </p>
          </div>
          <div className="rounded-[24px] border border-[var(--border)] bg-white/78 p-4">
            <p className="text-sm font-semibold text-[var(--foreground)]">
              {isEditMode ? "Ajuste controlado de stock" : "Umbral de stock"}
            </p>
            <p className="mt-2 text-sm text-[var(--muted)]">
              {isEditMode
                ? "El stock actual se conserva como referencia. El ajuste permite sumar unidades o retirar mercadería con valores negativos."
                : "El stock mínimo te ayuda a detectar qué productos necesitan reposición."}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
