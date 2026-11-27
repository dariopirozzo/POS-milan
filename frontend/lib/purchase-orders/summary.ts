export type SummaryRow = {
  id: string;
  price: number | null;
  priceStatus: "known" | "provisional" | "pending";
  unit: "units" | "unconfirmed";
};

export type OrderSummary = {
  lines: number;
  units: number;
  unconfirmedQuantity: number;
  total: number;
  provisionalLines: number;
  pendingLines: number;
  /** True when the total leaves out unpriced lines or relies on prices that are not confirmed. */
  isPartial: boolean;
};

/** Line amount in pesos, rounded half up to cents after removing floating point noise. */
export function lineAmount(price: number, quantity: number) {
  return Math.round(Number((price * quantity * 100).toFixed(4))) / 100;
}

export function summarizeOrder(rows: SummaryRow[], quantities: ReadonlyMap<string, number>): OrderSummary {
  let cents = 0;
  const summary: OrderSummary = { lines: 0, units: 0, unconfirmedQuantity: 0, total: 0, provisionalLines: 0, pendingLines: 0, isPartial: false };
  for (const row of rows) {
    const quantity = quantities.get(row.id) ?? 0;
    if (quantity <= 0) continue;
    summary.lines += 1;
    if (row.unit === "units") summary.units += quantity;
    else summary.unconfirmedQuantity += quantity;
    if (row.price === null || row.priceStatus === "pending") {
      summary.pendingLines += 1;
      continue;
    }
    if (row.priceStatus === "provisional") summary.provisionalLines += 1;
    cents += Math.round(lineAmount(row.price, quantity) * 100);
  }
  summary.total = cents / 100;
  summary.isPartial = summary.pendingLines > 0 || summary.provisionalLines > 0;
  return summary;
}

/** Accepts only whole, non-negative quantities. Returns null for an empty field. */
export function parseQuantityInput(text: string): { ok: true; value: number | null } | { ok: false } {
  const clean = text.trim();
  if (!clean) return { ok: true, value: null };
  if (!/^\d{1,5}$/.test(clean)) return { ok: false };
  return { ok: true, value: Number(clean) };
}
