"use client";

import { useParams, useRouter } from "next/navigation";
import { useMemo } from "react";
import { ApiError } from "@/lib/api/client";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { ProductForm } from "@/components/products/product-form";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProducts, useUpdateProduct } from "@/lib/hooks/use-products";

export default function EditProductPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const productId = params?.id ?? "";
  const { data: products, isLoading, isError } = useProducts();
  const updateProduct = useUpdateProduct();

  const product = products?.find((entry) => entry.id === productId);
  const productFormValues = useMemo(
    () =>
      product
        ? {
            name: product.name,
            barcode: product.barcode ?? "",
            alternateBarcodes: product.alternateBarcodes ?? [],
            price: product.price,
            cost: product.cost,
            profitPercentage: product.profitPercentage,
            stock: product.stock,
            category: product.category ?? "SIN RUBRO",
            supplier: product.supplier ?? "",
            supplierId: product.supplierId,
            minimumStock: product.minimumStock,
            vatTreatment: product.vatTreatment,
          }
        : null,
    [product],
  );
  const isLoadingProduct = isLoading || (!products && !isError);

  return (
    <AppShell
      title="Editar producto"
      subtitle="Actualizá datos del catálogo y ajustá stock al inventario"
      headerVariant="products"
      headerBadge="Edición"
      headerBadgeTooltip="Estás modificando los datos de un producto existente del catálogo."
    >
      {isLoadingProduct ? (
        <Card>
          <CardContent className="space-y-4 p-6">
            <div>
              <p className="text-sm font-semibold text-[var(--foreground)]">Cargando producto...</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Estamos trayendo la información actual del catálogo.
              </p>
            </div>
            <Skeleton className="h-[520px]" />
          </CardContent>
        </Card>
      ) : null}

      {!isLoadingProduct && product && productFormValues ? (
        <ProductForm
          key={product.id}
          mode="edit"
          catalog={products}
          productId={product.id}
          initialValues={productFormValues}
          updatedAt={product.updatedAt}
          isLoading={updateProduct.isPending}
          onSubmit={async (values) => {
            try {
              await updateProduct.mutateAsync({
                id: product.id,
                payload: values,
              });
              toast.success("Producto actualizado");
              router.push("/products");
            } catch (error) {
              toast.error(error instanceof ApiError && error.status === 409
                ? error.message : error instanceof ApiError && error.status === 403
                  ? "Tu usuario no tiene permiso para guardar estos cambios. Actualizá la página y revisá tu sesión."
                  : "No se pudo actualizar el producto", { duration: 10000 });
            }
          }}
        />
      ) : null}

      {!isLoadingProduct && !isError && !product ? (
        <Card>
          <CardContent className="p-6 text-sm text-[var(--danger)]">
            No se encontró el producto que querés editar.
          </CardContent>
        </Card>
      ) : null}

      {isError ? (
        <Card>
          <CardContent className="p-6 text-sm text-[var(--danger)]">
            No se pudieron cargar los productos desde la API.
          </CardContent>
        </Card>
      ) : null}
    </AppShell>
  );
}
