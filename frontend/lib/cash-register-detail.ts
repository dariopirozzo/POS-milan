import type { CashRegisterClosureDetail } from "@/lib/api/types";

export const CASH_REGISTER_PAYMENT_LABELS = {
  cash: "Efectivo", transfer: "Transferencia", credit_card: "Tarjeta de crédito", debit_card: "Débito",
};

const dateTime = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatCashRegisterDate(value: string) {
  return dateTime.format(new Date(value));
}

export type CashRegisterMovement = {
  id: string;
  title: string;
  detail: string | null;
  date: string;
  payment: string;
  amount: number;
};

export function cashRegisterSaleReference(id: string, ticketNumber: number | null) {
  return ticketNumber == null ? id.slice(-8).toUpperCase() : `#${ticketNumber}`;
}

export function cashRegisterSaleItems(closure: CashRegisterClosureDetail) {
  return closure.sales.flatMap(sale => (sale.items ?? []).map(item => ({
    ...item,
    saleId: sale.id,
    customerName: sale.customerName,
    date: sale.createdAt,
  })));
}

export function cashRegisterSalesNote(closure: CashRegisterClosureDetail) {
  const notes = [];
  if (closure.sales.some(sale => sale.discountAmount > 0)) {
    notes.push("Los subtotales son por producto. El total vendido incluye los descuentos.");
  }
  const missingLines = closure.sales.filter(sale => !sale.items?.length).length;
  if (missingLines) {
    notes.push(missingLines === 1 ? "Una venta no tiene productos disponibles." : `${missingLines} ventas no tienen productos disponibles.`);
  }
  return notes.join(" ");
}

export function cashRegisterMovements(closure: CashRegisterClosureDetail) {
  const expenses: CashRegisterMovement[] = [...closure.supplierPayments]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(expense => ({
      id: expense.id,
      title: expense.note || expense.supplierName || "Sin motivo informado",
      detail: expense.note && expense.supplierName ? expense.supplierName : "",
      date: expense.createdAt,
      payment: CASH_REGISTER_PAYMENT_LABELS[expense.paymentMethod],
      amount: expense.amount,
    }));

  const receipts: CashRegisterMovement[] = closure.accountReceipts.map(receipt => ({
    id: `${receipt.saleId}-${receipt.reference}`,
    title: `Venta ${cashRegisterSaleReference(receipt.saleId, receipt.ticketNumber)}`,
    detail: receipt.customerName,
    date: receipt.createdAt,
    payment: CASH_REGISTER_PAYMENT_LABELS[receipt.method],
    amount: receipt.amount,
  }));

  return [
    { title: "Egresos", description: "Motivo", rows: expenses,
      total: Object.values(closure.supplierPaymentTotals).reduce((sum, amount) => sum + amount, 0) },
    ...(receipts.length ? [{ title: "Cobros de cuenta", description: "Venta / cliente", rows: receipts,
      total: receipts.reduce((sum, receipt) => sum + receipt.amount, 0) }] : []),
  ] as const;
}
