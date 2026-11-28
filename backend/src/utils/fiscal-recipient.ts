import { AppError } from './appError';

export const INVOICE_LETTERS = ['A', 'B'] as const;
export type InvoiceLetter = (typeof INVOICE_LETTERS)[number];

export type FiscalRecipientInput = {
  name?: string | null;
  address?: string | null;
  documentType?: number | null;
  documentNumber?: string | null;
  conditionIvaReceptorId?: number | null;
};

export type SaleInvoiceSelection = { invoiceLetter: InvoiceLetter; fiscalRecipient?: FiscalRecipientInput | null };

export const INVOICE_A_CONDITIONS = [1, 6, 13, 16];
export const INVOICE_B_CONDITIONS = [4, 5, 15];
export const CONSUMER_IDENTIFICATION_MINIMUM = 10_000_000;
export const FISCAL_IVA_LABELS: Record<number, string> = {
  1: 'IVA Responsable Inscripto',
  4: 'IVA Sujeto Exento',
  5: 'Consumidor Final',
  6: 'Responsable Monotributo',
  13: 'Monotributista Social',
  15: 'IVA No Alcanzado',
  16: 'Monotributo Trabajador Independiente Promovido',
};

export function isValidFiscalDocument(type?: number | null, value?: string | null) {
  if (!value || !/^[\d\s-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  if (!Number(digits)) return false;
  if (type === 96) return /^\d{7,8}$/.test(digits);
  if (type === 91 || type === 94) return /^\d{1,11}$/.test(digits);
  if (type === 86 || type === 87) return /^\d{11}$/.test(digits);
  if (type !== 80 || digits.length !== 11) return false;

  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0);
  return (11 - (sum % 11)) % 11 === Number(digits[10]);
}

export function storedInvoiceLetter(recipient?: FiscalRecipientInput | null): InvoiceLetter | undefined {
  if (!recipient?.name?.trim() || !isValidFiscalDocument(recipient.documentType, recipient.documentNumber)) return;
  const condition = recipient.conditionIvaReceptorId ?? 5;
  if (INVOICE_A_CONDITIONS.includes(condition) && recipient.documentType === 80 && recipient.address?.trim()) return 'A';
  if (INVOICE_B_CONDITIONS.includes(condition)) return 'B';
}

export function normalizeFiscalRecipient(letter: InvoiceLetter, input?: FiscalRecipientInput | null) {
  const condition = input?.conditionIvaReceptorId ?? 5;
  const name = input?.name?.trim() ?? '';
  const address = input?.address?.trim() ?? '';
  const documentType = input?.documentType;
  const documentNumber = input?.documentNumber?.replace(/\D/g, '') ?? '';

  if (letter === 'A' && (!name || !address || documentType !== 80 || !INVOICE_A_CONDITIONS.includes(condition))) {
    throw new AppError('Para Factura A, completá razón social, domicilio fiscal, CUIT y condición frente al IVA', 400);
  }
  if (letter === 'B' && !INVOICE_B_CONDITIONS.includes(condition)) {
    throw new AppError('La condición frente al IVA del cliente requiere Factura A', 400);
  }
  if (letter === 'B' && condition === 5 && !documentNumber && !documentType) return null;
  if (!documentType || !isValidFiscalDocument(documentType, input?.documentNumber)) {
    throw new AppError(letter === 'A' ? 'Ingresá un CUIT válido' : 'Ingresá un documento válido para Factura B', 400);
  }
  return { name, address, documentType, documentNumber, conditionIvaReceptorId: condition };
}
