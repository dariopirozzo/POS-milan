import { HeaderField, OrderRow, TemplateMapping, normalize, readQuantity, summarizeSheets } from './types';
import { SheetData, Workbook } from '../xlsx';

export const BIOBELLUS_ID = 'biobellus-mayorista';

/**
 * Decisions still open with the business. While `tariffColumn` is null no price is applied
 * and every tariff is shown as a reference. While `quantityUnit` is 'unconfirmed' the column A
 * quantity is not labelled as units or packs.
 */
const decisions: { tariffColumn: string | null; quantityUnit: 'units' | 'unconfirmed' } = {
  tariffColumn: null,
  quantityUnit: 'unconfirmed',
};

const TARIFF_COLUMNS = ['E', 'F', 'G', 'H'];
const HEADER_LABELS: [string, string][] = [
  ['razon social', 'Razón social'],
  ['direccion', 'Dirección'],
  ['cuit', 'CUIT / DNI'],
  ['telefono', 'Teléfono'],
  ['observaciones', 'Observaciones'],
  ['retira', 'Retira / Expreso / Envío'],
];

function isColumnHeader(sheet: SheetData, row: number) {
  return normalize(sheet.text(row, 'A')) === 'cantidad' && normalize(sheet.text(row, 'B')) === 'codigo'
    && normalize(sheet.text(row, 'C')) === 'nombre articulo' && normalize(sheet.text(row, 'D')).startsWith('unid');
}

function firstColumnHeader(sheet: SheetData) {
  for (let row = 1; row <= Math.min(sheet.maxRow, 30); row += 1) if (isColumnHeader(sheet, row)) return row;
  return null;
}

function readHeaderFields(sheet: SheetData, firstHeader: number): HeaderField[] {
  const fields: HeaderField[] = [];
  for (let row = 3; row < firstHeader; row += 1) {
    const label = normalize(sheet.text(row, 'B'));
    const match = HEADER_LABELS.find(([key]) => label.startsWith(key));
    if (!match) continue;
    fields.push({ id: `${row}`, label: match[1], sheet: 0, cell: `D${row}`, value: sheet.text(row, 'D'), maxLength: 200 });
  }
  return fields;
}

/** Quantity in A, tariffs in E–H. The tariff columns can change from one block to the next. */
export const biobellus: TemplateMapping = {
  id: BIOBELLUS_ID,
  version: 1,
  label: 'Lista mayorista con tarifas y unidades por bulto',
  detect(workbook: Workbook) {
    const sheet = workbook.sheets[0];
    return sheet && firstColumnHeader(sheet) !== null ? { status: 'match' } : { status: 'none' };
  },
  parse(workbook: Workbook) {
    const sheet = workbook.sheets[0];
    const firstHeader = firstColumnHeader(sheet)!;
    const rows: OrderRow[] = [];
    let block = 'General';
    let tariffs: { col: string; label: string }[] = [];

    for (let row = firstHeader; row <= sheet.maxRow; row += 1) {
      if (isColumnHeader(sheet, row)) {
        tariffs = TARIFF_COLUMNS.map(col => ({ col, label: sheet.text(row, col).replace(/\s+/g, ' ') })).filter(tariff => tariff.label);
        continue;
      }
      const code = sheet.text(row, 'B');
      const name = sheet.text(row, 'C');
      const references = tariffs.flatMap(({ col, label }) => {
        const value = sheet.number(row, col);
        return value !== null && value > 0 ? [{ label, value }] : [];
      });
      if (!name || sheet.cell(row, 'A')?.hasFormula || (!references.length && !code)) {
        const title = (sheet.text(row, 'B') || sheet.text(row, 'A')).replace(/\s+/g, ' ');
        if (title && title !== '.' && !name) block = title;
        continue;
      }
      const perPack = sheet.number(row, 'D');
      const { quantity, unexpected } = readQuantity(sheet, row, 'A');
      const tariff = decisions.tariffColumn ? tariffs.find(item => item.col === decisions.tariffColumn) : undefined;
      const price = tariff ? references.find(reference => reference.label === tariff.label)?.value ?? null : null;
      rows.push({
        id: `0!A${row}`, sheet: 0, sheetName: sheet.name, block, row, cell: `A${row}`, code, name,
        price, priceStatus: price === null ? 'pending' : 'known',
        pricingNote: price === null ? 'Tarifa a aplicar pendiente de confirmar' : undefined,
        unitsPerPack: perPack !== null && perPack > 0 ? perPack : null,
        references, unit: decisions.quantityUnit, originalQuantity: quantity, unexpected,
      });
    }

    return {
      rows, sheets: summarizeSheets(workbook, rows),
      list: { label: sheet.text(1, 'B') || undefined },
      headerFields: readHeaderFields(sheet, firstHeader),
      pendingRules: [
        'Tarifa que corresponde aplicar (se muestran todas como referencia).',
        'Si la cantidad de la columna A son unidades o bultos.',
      ],
      notes: ['El encabezado comercial es obligatorio para el proveedor: completá los campos antes de descargar.'],
    };
  },
};
