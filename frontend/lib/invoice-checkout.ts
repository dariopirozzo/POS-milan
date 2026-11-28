import type { Customer, InvoiceLetter } from "@/lib/api";

export const CONSUMER_IDENTIFICATION_MINIMUM = 10_000_000;

export const INVOICE_A_CONDITIONS = [
  { value: 1, label: "IVA Responsable Inscripto" },
  { value: 6, label: "Responsable Monotributo" },
  { value: 13, label: "Monotributista Social" },
  { value: 16, label: "Monotributo Trabajador Independiente Promovido" },
];

export const INVOICE_B_CONDITIONS = [
  { value: 5, label: "Consumidor final" },
  { value: 4, label: "IVA Sujeto Exento" },
  { value: 15, label: "IVA No Alcanzado" },
];

export const FISCAL_DOCUMENT_TYPES = [
  { value: 96, label: "DNI" },
  { value: 80, label: "CUIT" },
  { value: 86, label: "CUIL" },
  { value: 87, label: "CDI" },
  { value: 91, label: "Cédula extranjera" },
  { value: 94, label: "Pasaporte" },
];

export function isFiscalRecipientRejection(message?: string | null) {
  return /\b(?:10015|10017|10063|10243)\b|(?:CUIT|DNI) del receptor inválido/i.test(message ?? "");
}

export function fiscalDocumentHint(type: number) {
  if (type === 96) return "DNI de 7 u 8 dígitos";
  if ([80, 86, 87].includes(type)) return `${FISCAL_DOCUMENT_TYPES.find(option => option.value === type)?.label} de 11 dígitos, con o sin guiones`;
  return "Número de documento";
}

export function isValidFiscalDocument(type: number | null, value: string) {
  if (!/^[\d\s-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  if (!Number(digits)) return false;
  if (type === 96) return /^\d{7,8}$/.test(digits);
  if (type === 91 || type === 94) return /^\d{1,11}$/.test(digits);
  if (type === 86 || type === 87) return /^\d{11}$/.test(digits);
  if (type !== 80 || digits.length !== 11) return false;

  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0);
  return (11 - (sum % 11)) % 11 === Number(digits[10]);
}

export function storedInvoiceLetter(customer?: Customer | null): InvoiceLetter | undefined {
  if (!customer?.name.trim() || !isValidFiscalDocument(customer.documentType, customer.documentNumber)) return;
  if (customer.documentType === 80 && customer.address.trim() &&
    INVOICE_A_CONDITIONS.some(option => option.value === customer.conditionIvaReceptorId)) return "A";
  if (INVOICE_B_CONDITIONS.some(option => option.value === customer.conditionIvaReceptorId)) return "B";
}
