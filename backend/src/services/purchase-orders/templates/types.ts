import { AppError } from '../../../utils/appError';
import { SheetData, Workbook } from '../xlsx';

export type QuantityUnit = 'units' | 'unconfirmed';
export type PriceStatus = 'known' | 'provisional' | 'pending';

export type OrderRow = {
  /** Stable identifier: sheet index + quantity cell, e.g. "0!B14". Codes can repeat, locations cannot. */
  id: string;
  sheet: number;
  sheetName: string;
  block: string;
  row: number;
  cell: string;
  code: string;
  name: string;
  price: number | null;
  priceStatus: PriceStatus;
  pricingNote?: string;
  offerPrice?: number | null;
  unitsPerPack?: number | null;
  notice?: string;
  references: { label: string; value: number }[];
  unit: QuantityUnit;
  originalQuantity: number | null;
  /** Raw content found in the order cell when it is not a valid quantity. */
  unexpected?: string;
};

export type HeaderField = {
  id: string;
  label: string;
  sheet: number;
  cell: string;
  value: string;
  maxLength: number;
  /** Printed label can share its cell with the editable value. */
  prefix?: string;
};

export type ParsedOrder = {
  rows: OrderRow[];
  sheets: { index: number; name: string; rows: number }[];
  list: { label?: string; validity?: string };
  headerFields: HeaderField[];
  /** Commercial decisions still open for this template, shown to the employee. */
  pendingRules: string[];
  /** Short notes about structures intentionally left out of the order. */
  notes: string[];
};

export type Detection =
  | { status: 'match' }
  | { status: 'partial'; reason: string }
  | { status: 'none' };

export type TemplateMapping = {
  id: string;
  version: number;
  label: string;
  detect(workbook: Workbook): Detection;
  parse(workbook: Workbook): ParsedOrder;
};

export const MAX_QUANTITY = 99999;

export function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesLabel(sheet: SheetData, row: number, col: string, expected: string) {
  return normalize(sheet.text(row, col)) === normalize(expected);
}

export function findRow(sheet: SheetData, predicate: (row: number) => boolean, from = 1, to = 80) {
  for (let row = from; row <= Math.min(to, sheet.maxRow); row += 1) if (predicate(row)) return row;
  return null;
}

export function readQuantity(sheet: SheetData, row: number, col: string) {
  const cell = sheet.cell(row, col);
  if (!cell || cell.value.kind === 'empty') return { quantity: null, unexpected: undefined };
  const { value } = cell;
  if (value.kind === 'number') {
    if (value.value === 0) return { quantity: null, unexpected: undefined };
    if (Number.isInteger(value.value) && value.value > 0 && value.value <= MAX_QUANTITY) return { quantity: value.value, unexpected: undefined };
    return { quantity: null, unexpected: String(value.value) };
  }
  if (value.kind === 'text') {
    const text = value.value.trim();
    return text ? { quantity: null, unexpected: text } : { quantity: null, unexpected: undefined };
  }
  return { quantity: null, unexpected: value.kind === 'error' ? value.value : String(value.value) };
}

export function priceOf(sheet: SheetData, row: number, col: string) {
  const value = sheet.number(row, col);
  return value !== null && value > 0 ? value : null;
}

export function requireSheet(workbook: Workbook, predicate: (sheet: SheetData) => boolean, label: string) {
  const sheet = workbook.sheets.find(predicate);
  if (!sheet) throw new AppError(`Plantilla pendiente de revisión: no se encontró ${label}.`, 422);
  return sheet;
}

export function summarizeSheets(workbook: Workbook, rows: OrderRow[]) {
  return workbook.sheets.map((sheet, index) => ({
    index,
    name: sheet.name,
    rows: rows.filter(row => row.sheet === index).length,
  })).filter(sheet => sheet.rows > 0);
}
