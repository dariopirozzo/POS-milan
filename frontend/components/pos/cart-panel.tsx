"use client";

import { Minus, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";

type CartItem = {
  product: {
    id: string;
    name: string;
  };
  quantity: number;
  price: number;
};

type CartPanelProps = {
  items: CartItem[];
  total: number;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onCheckout: (
    method: "cash" | "transfer" | "card" | "mercadopago",
  ) => Promise<void>;
};

export function CartPanel({
  items,
  total,
  onUpdateQuantity,
  onRemove,
  onCheckout,
}: CartPanelProps) {
  const itemCount = items.reduce((acc, item) => acc + item.quantity, 0);

  return (
    <Card className="min-w-0 overflow-hidden xl:sticky xl:top-[112px]">
      <CardHeader className="relative">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-[linear-gradient(90deg,#455A64_0%,#00BFA5_55%,#FFB300_100%)]" />
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardDescription>Checkout</CardDescription>
            <CardTitle className="text-3xl">Cart</CardTitle>
          </div>
          <Badge variant="secondary" tooltip="Cantidad total de unidades agregadas al carrito actual.">{itemCount} items</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item.product.id}
              className="rounded-[24px] border border-[var(--border)] bg-white/82 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-[var(--foreground)]">
                    {item.product.name}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Unit {formatCurrency(item.price)}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => onRemove(item.product.id)}
                  aria-label={`Remove ${item.product.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 rounded-[20px] border border-[var(--border)] bg-[var(--card)] p-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl"
                    onClick={() => onUpdateQuantity(item.product.id, Math.max(1, item.quantity - 1))}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="w-8 text-center text-sm font-semibold text-[var(--foreground)]">
                    {item.quantity}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-xl"
                    onClick={() => onUpdateQuantity(item.product.id, item.quantity + 1)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-sm font-semibold text-[var(--foreground)]">
                  {formatCurrency(item.price * item.quantity)}
                </p>
              </div>
            </div>
          ))}

          {items.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-[var(--border-strong)] bg-white/60 p-8 text-center text-sm text-[var(--muted)]">
              Cart is empty
            </div>
          ) : null}
        </div>

        <div className="space-y-4 rounded-[28px] border border-[var(--border)] bg-white/86 p-4">
          <div className="flex items-center justify-between text-base font-semibold text-[var(--foreground)]">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              className="w-full"
              variant="default"
              disabled={items.length === 0}
              onClick={() => onCheckout("cash")}
            >
              Cash
            </Button>
            <Button
              className="w-full"
              variant="secondary"
              disabled={items.length === 0}
              onClick={() => onCheckout("transfer")}
            >
              Transfer
            </Button>
            <Button
              className="w-full"
              variant="outline"
              disabled={items.length === 0}
              onClick={() => onCheckout("card")}
            >
              Card
            </Button>
            <Button
              className="w-full"
              variant="warning"
              disabled={items.length === 0}
              onClick={() => onCheckout("mercadopago")}
            >
              MercadoPago
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
