"use client";

import { useRole } from "@/lib/auth/access";
import { SupplierSelect } from "@/components/products/supplier-select";

import { useProductCategories } from "@/lib/hooks/use-products";

import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";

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
import type { CreateProductInput, Product, VatTreatment } from "@/lib/api";
import { generateProductBarcode } from "@/lib/api/products";

type ProductFormProps = {
  catalog?: Product[];
  productId?: string;
  onSubmit: (payload: CreateProductInput) => Promise<void>;
  isLoading?: boolean;
  initialValues?: CreateProductInput;
  mode?: "create" | "edit";
  updatedAt?: string;
};

const VAT_OPTIONS = [0, 2.5, 5, 10.5, 21, 27] as const;

const INITIAL_VALUES: CreateProductInput = {
  name: "",
  barcode: "",
  alternateBarcodes: [],
  price: 0,
  cost: 0,
  profitPercentage: 30,
  stock: 0,
  category: "",
  supplier: "",
  minimumStock: 10,
  vatTreatment: 21,
};

export function ProductForm({
  catalog,
  productId,
  onSubmit,
  isLoading,
  initialValues,
  mode = "create",
  updatedAt,
}: ProductFormProps) {
  const { data: categories = [], isError: categoriesError, isPending: categoriesLoading } = useProductCategories();
  const normalizedInitial = initialValues ? {
    ...initialValues,
    profitPercentage: initialValues.profitPercentage ?? (initialValues.cost > 0 ? ((initialValues.price - initialValues.cost) / initialValues.cost) * 100 : 0),
  } : INITIAL_VALUES;
  const [values, setValues] = useState<CreateProductInput>(normalizedInitial);
  const barcodeOwners = useMemo(() => {
    const owners = new Map<string, string>();
    for (const product of catalog ?? []) {
      if (product.id === productId) continue;
      for (const code of [product.barcode, ...(product.alternateBarcodes ?? [])]) {
        if (code) owners.set(code, product.name);
      }
    }
    return owners;
  }, [catalog, productId]);
  const conflicts = [values.barcode ?? "", ...(values.alternateBarcodes ?? [])]
    .map(code => code.replace(/\s+/g, ""))
    .filter(code => barcodeOwners.has(code));
  const [eanDraft, setEanDraft] = useState("");
  const [currentStockDraft, setCurrentStockDraft] = useState(String(normalizedInitial.stock));
  const [stockAdjustment, setStockAdjustment] = useState("0");
  const [stockError, setStockError] = useState("");
  const generateBarcode = useMutation({
    mutationFn: generateProductBarcode,
    onSuccess: (barcode) => setValues((previous) => ({
      ...previous,
      barcode,
      alternateBarcodes: previous.alternateBarcodes?.filter((code) => code !== barcode),
    })),
  });
  const isEditMode = mode === "edit";
  const showProfitPercentage = useRole() === "admin" || isEditMode;
  const updatedAtDate = updatedAt ? new Date(updatedAt) : null;
  const salePrice = !showProfitPercentage ? values.price : initialValues && isEditMode && values.cost === initialValues.cost &&
    (values.cost === 0 || values.profitPercentage === normalizedInitial.profitPercentage)
    ? initialValues.price
    : Number((values.cost * (1 + values.profitPercentage / 100)).toFixed(2));
  const currentStock = Number(currentStockDraft);
  const adjustment = Number(stockAdjustment);
  const finalStock = isEditMode ? currentStock + adjustment : values.stock;

  const handleChange = <K extends keyof CreateProductInput>(
    key: K,
    value: CreateProductInput[K],
  ) => {
    setValues((previous) => ({ ...previous, [key]: value }));
  };

  const addAlternateBarcodes = () => {
    const principal = (values.barcode ?? "").replace(/\s+/g, "");
    const codes = [...new Set([
      ...(values.alternateBarcodes ?? []),
      ...eanDraft.split(",").map((code) => code.replace(/\s+/g, "")),
    ])].filter((code) => code && code !== principal);
    handleChange("alternateBarcodes", codes);
    setEanDraft("");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (generateBarcode.isPending) return;

    if (eanDraft.trim()) {
      addAlternateBarcodes();
      return;
    }

    if (isEditMode) {
      if (!currentStockDraft.trim() || !Number.isInteger(currentStock) ||
          !stockAdjustment.trim() || !Number.isInteger(adjustment)) {
        setStockError("Ingresá un stock actual entero y un ajuste en unidades enteras.");
        return;
      }

    }

    setStockError("");

    await onSubmit({
      ...values,
      price: salePrice,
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
          {isEditMode ? (
            <p className="mt-2 text-sm text-[var(--muted)]">
              Última actualización: {updatedAtDate && Number.isFinite(updatedAtDate.getTime())
                ? new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(updatedAtDate)
                : "fecha no disponible"}
            </p>
          ) : null}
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
              <Label htmlFor="barcode">Código de barras principal</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="barcode"
                  className="min-w-36 flex-1"
                  disabled={generateBarcode.isPending}
                  placeholder="Opcional"
                  value={values.barcode ?? ""}
                  onChange={(event) => {
                    const barcode = event.target.value;
                    setValues((previous) => ({
                      ...previous,
                      barcode,
                      alternateBarcodes: previous.alternateBarcodes?.filter(
                        (code) => code !== barcode.replace(/\s+/g, ""),
                      ),
                    }));
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={generateBarcode.isPending || isLoading || Boolean(values.barcode?.trim())}
                  onClick={() => generateBarcode.mutate()}
                >
                  {generateBarcode.isPending ? "Generando…" : "Generar código de barras"}
                </Button>
              </div>
              {generateBarcode.isError && <p role="alert" className="text-sm text-red-700">{generateBarcode.error.message}</p>}
            </div>

            <div className="space-y-2 md:col-span-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Label htmlFor="alternate-barcodes">Códigos de barras alternativos</Label>
                <span className="text-xs text-[var(--muted)]">
                  {(values.alternateBarcodes ?? []).length} cargados · sin límite
                </span>
              </div>
              {conflicts.length > 0 && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                  <p className="font-semibold">Estos códigos ya figuran en otros productos</p>
                  {conflicts.map(code => <p key={code}>{code} · {barcodeOwners.get(code)}</p>)}
                  <p>Revisá el código principal o quitá los alternativos marcados con × para guardar el resto.</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {(values.alternateBarcodes ?? []).map((code) => (
                  <button
                    key={code}
                    type="button"
                    aria-label={`Quitar código de barras ${code}`}
                    className={`rounded-full border px-3 py-1 text-sm ${barcodeOwners.has(code) ? "border-red-400 bg-red-50 text-red-900" : "border-[var(--border)]"}`}
                    onClick={() => handleChange("alternateBarcodes", values.alternateBarcodes?.filter((item) => item !== code))}
                  >
                    {code} ×
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="alternate-barcodes"
                  placeholder="Agregá un código de barras con Enter o coma"
                  value={eanDraft}
                  onChange={(event) => setEanDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === ",") {
                      event.preventDefault();
                      addAlternateBarcodes();
                    }
                  }}
                  onBlur={addAlternateBarcodes}
                />
                <Button type="button" variant="outline" onClick={addAlternateBarcodes} disabled={!eanDraft.trim()}>
                  Agregar códigos
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="category">Categoría</Label>
              <Select
                id="category"
                required
                disabled={categoriesLoading || categoriesError}
                value={values.category}
                onChange={(event) => handleChange("category", event.target.value)}
              >
                <option value="" disabled>{categoriesLoading ? "Cargando categorías…" : "Seleccioná una categoría"}</option>
                {categories.filter((category) => category.active || category.name === values.category).map((category) => (
                  <option key={category._id} value={category.name}>{category.name}</option>
                ))}
              </Select>
              {categoriesError ? <p role="alert">No se pudieron cargar las categorías.</p> : null}
            </div>

            <div className="space-y-2">
              {showProfitPercentage ? <>
              <Label htmlFor="profitPercentage">Porcentaje de ganancia (%)</Label>
              <Input
                id="profitPercentage"
                type="number"
                min="-100"
                step="1"
                required
                value={values.profitPercentage}
                onChange={(event) => handleChange("profitPercentage", Number(event.target.value))}
              />
              <p className="text-sm text-[var(--muted)]">Precio de venta: {new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(salePrice)}</p>
              </> : <><Label htmlFor="salePrice">Precio de venta</Label><Input id="salePrice" type="number" min="0" step="0.01" required value={values.price} onChange={event => handleChange("price", Number(event.target.value))} /></>}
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
                  <Input id="current-stock" type="number" step="1" required value={currentStockDraft} onChange={(event) => { setCurrentStockDraft(event.target.value); setStockError(""); }} />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="stock-adjustment">Ajuste de stock</Label>
                  <Input
                    id="stock-adjustment"
                    type="text"
                    inputMode="numeric"
                    pattern="-?[0-9]+"
                    required
                    value={stockAdjustment}
                    onChange={(event) => {
                      setStockAdjustment(event.target.value);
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
              <Label htmlFor="supplier">Proveedor (opcional)</Label>
              <SupplierSelect
                id="supplier"
                supplierId={values.supplierId}
                supplier={values.supplier}
                onChange={(supplier) => setValues((previous) => ({ ...previous, ...supplier }))}
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap justify-end gap-2">
              
              <Button type="submit" disabled={isLoading || generateBarcode.isPending || categoriesLoading || categoriesError}>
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
                ? "Podés editar el stock actual y aplicar un ajuste positivo o negativo para obtener el stock final."
                : "El stock mínimo te ayuda a detectar qué productos necesitan reposición."}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
