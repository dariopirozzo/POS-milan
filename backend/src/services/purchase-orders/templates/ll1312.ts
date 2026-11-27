import { OrderRow, TemplateMapping, normalize, priceOf, readQuantity, summarizeSheets } from './types';
import { SheetData, Workbook } from '../xlsx';

export const LL1312_ID = 'll-listas-por-proveedor';

function isBlockHeader(sheet: SheetData, row: number) {
  return normalize(sheet.text(row, 'A')) === 'codigo' && normalize(sheet.text(row, 'D')) === 'oferta'
    && normalize(sheet.text(row, 'E')) === 'u/b' && normalize(sheet.text(row, 'F')) === 'ctdo.';
}

function firstHeader(sheet: SheetData) {
  for (let row = 1; row <= Math.min(sheet.maxRow, 30); row += 1) if (isBlockHeader(sheet, row)) return row;
  return null;
}

function validity(sheet: SheetData) {
  for (let row = 1; row <= 5; row += 1) {
    const text = sheet.text(row, 'A');
    if (normalize(text).startsWith('vigencia')) return text;
  }
  return undefined;
}

/** Several supplier blocks in one sheet. B holds the quantity even though its header is empty. */
export const ll1312: TemplateMapping = {
  id: LL1312_ID,
  version: 1,
  label: 'Lista por proveedor con oferta y unidades por bulto',
  detect(workbook: Workbook) {
    const sheet = workbook.sheets[0];
    return sheet && firstHeader(sheet) !== null ? { status: 'match' } : { status: 'none' };
  },
  parse(workbook: Workbook) {
    const sheet = workbook.sheets[0];
    const rows: OrderRow[] = [];
    let block = '';
    for (let row = firstHeader(sheet)!; row <= sheet.maxRow; row += 1) {
      if (isBlockHeader(sheet, row)) {
        block = sheet.text(row, 'C') || block;
        continue;
      }
      const code = sheet.text(row, 'A');
      const name = sheet.text(row, 'C');
      const common = priceOf(sheet, row, 'F');
      if (!code || !name || sheet.cell(row, 'B')?.hasFormula) continue;
      const offer = priceOf(sheet, row, 'D');
      const { quantity, unexpected } = readQuantity(sheet, row, 'B');
      const perPack = sheet.number(row, 'E');
      rows.push({
        id: `0!B${row}`, sheet: 0, sheetName: sheet.name, block, row, cell: `B${row}`, code, name,
        price: common, priceStatus: common === null ? 'pending' : offer !== null ? 'provisional' : 'known',
        pricingNote: common === null ? 'Sin precio en la lista'
          : offer !== null ? 'Valorizado a precio común: el criterio de aplicación de la oferta está pendiente' : undefined,
        offerPrice: offer,
        unitsPerPack: perPack !== null && perPack > 0 ? perPack : null,
        references: [], unit: 'units', originalQuantity: quantity, unexpected,
      });
    }
    return {
      rows, sheets: summarizeSheets(workbook, rows),
      list: { label: sheet.name ? `Lista ${sheet.name}` : undefined, validity: validity(sheet) },
      headerFields: [],
      pendingRules: ['Criterio de aplicación del precio de oferta (se muestra el importe a precio común y a precio de oferta como referencia).'],
      notes: ['Las fórmulas de importes (G y H) se conservan tal como las envió el proveedor, incluidos los errores previos.'],
    };
  },
};
