"use client";

import { useRouter } from "next/navigation";
import { ApiError } from "@/lib/api/client";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { ProductForm } from "@/components/products/product-form";
import { useCreateProduct } from "@/lib/hooks/use-products";

export default function NewProductPage() {
  const createProduct = useCreateProduct();
  const router = useRouter();

  return (
    <AppShell
      title="Nuevo producto"
      subtitle="Agregá un artículo al catálogo y dejalo disponible en el punto de venta"
      headerVariant="products"
      headerBadge="Alta de producto"
      headerBadgeTooltip="Estás creando un producto nuevo que se incorporará al catálogo y al punto de venta."
    >
      <ProductForm
        isLoading={createProduct.isPending}
        onSubmit={async (values) => {
          try {
            await createProduct.mutateAsync(values);
            toast.success("Producto creado");
            router.push("/products");
          } catch (error) {
            toast.error(error instanceof ApiError && error.status === 409
              ? error.message : "No se pudo crear el producto", { duration: 10000 });
          }
        }}
      />
    </AppShell>
  );
}
