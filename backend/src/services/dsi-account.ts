type Link = { Tipo: string; IdImputacion: number; Importe: number };

// The original DSI links remain intact for historical reports. A correction
// only supersedes the allocation to this sale in the Milan customer account.
export function accountLinks(sale: Record<string, unknown>): Link[] {
  const links = (sale.imputaciones ?? []) as Link[];
  const correction = sale.milanReceiptCorrection as { receiptId: number; originalAmount: number } | undefined;
  if (!correction) return links;
  return links.filter(link => link.Tipo !== 'P' || link.IdImputacion !== correction.receiptId || link.Importe !== correction.originalAmount);
}
