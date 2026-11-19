import { apiRequest } from "@/lib/api/client";
import { type CreatePurchaseInput } from "@/lib/api/types";
import { getProducts } from "@/lib/api/products";

function normalize(value: string) {
  return value.trim().toLowerCase();
}

export async function createPurchase(payload: CreatePurchaseInput) {
  const products = await getProducts();
  const firstRequestedProduct = payload.products
    .split(",")
    .map((value) => value.trim())
    .find(Boolean);

  const matchedProduct = products.find((product) => {
    const requested = normalize(firstRequestedProduct ?? "");
    return (
      normalize(product.barcode ?? "") === requested ||
      normalize(product.name).includes(requested)
    );
  });

  if (!matchedProduct) {
    throw new Error("Purchase requires an existing product name or barcode");
  }

  const unitCost = payload.quantity > 0 ? payload.price / payload.quantity : payload.price;

  return apiRequest<{ id: string; status: string }>("/purchases", {
    method: "POST",
    body: {
      supplier: payload.supplier,
      items: [
        {
          productId: matchedProduct.id,
          quantity: payload.quantity,
          cost: Number(unitCost.toFixed(2)),
        },
      ],
    },
  });
}
