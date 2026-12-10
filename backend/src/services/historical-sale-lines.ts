import { Types } from 'mongoose';
import { SaleItem } from '../models/SaleItem';

export type HistoricalSaleLine = {
  Renglon: number;
  CodArticulo: string;
  Descripcion?: string;
  Cantidad: number;
  ImpUnitario: number;
  ImpNeto: number;
  PorIva?: number;
  ImpInt?: number;
};

export async function withHistoricalSaleLines<T extends { _id: Types.ObjectId; detalle?: HistoricalSaleLine[] }>(sales: T[]) {
  const missing = sales.filter(sale => !Array.isArray(sale.detalle)).map(sale => sale._id);
  if (!missing.length) return sales;
  const rows = await SaleItem.find({ saleId: { $in: missing }, lineNumber: { $exists: true } })
    .select('saleId lineNumber productCode historicalDescription quantity unitNet net vatTreatment internalTax')
    .sort({ lineNumber: 1 }).lean();
  const details = new Map<string, HistoricalSaleLine[]>();
  for (const row of rows) {
    const id = String(row.saleId);
    const lines = details.get(id) ?? [];
    lines.push({
      Renglon: row.lineNumber!,
      CodArticulo: row.productCode ?? '',
      Descripcion: row.historicalDescription,
      Cantidad: row.quantity,
      ImpUnitario: row.unitNet!,
      ImpNeto: row.net!,
      PorIva: typeof row.vatTreatment === 'number' ? row.vatTreatment : 0,
      ImpInt: row.internalTax ?? 0,
    });
    details.set(id, lines);
  }
  return sales.map(sale => Array.isArray(sale.detalle)
    ? sale
    : { ...sale, detalle: details.get(String(sale._id)) ?? [] });
}
