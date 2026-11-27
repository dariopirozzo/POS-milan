import { OrderRow, TemplateMapping, findRow, matchesLabel, priceOf, readQuantity, summarizeSheets } from './types';
import { SheetData, Workbook } from '../xlsx';

export const DOC_LISTA_ID = 'doc-lista-simple';

function headerRow(sheet: SheetData) {
  return findRow(sheet, row =>
    matchesLabel(sheet, row, 'A', 'Codigo') && matchesLabel(sheet, row, 'B', 'Descripcion')
    && matchesLabel(sheet, row, 'C', 'Precio') && matchesLabel(sheet, row, 'D', 'Cantidad'), 1, 10);
}

/**
 * Single-sheet list: A code, B description, C price, D quantity.
 * Rows without a price are category titles, unless the supplier already typed a quantity
 * or a non-numeric price note, which marks a real article whose price is pending.
 */
export const docLista: TemplateMapping = {
  id: DOC_LISTA_ID,
  version: 1,
  label: 'Lista simple (código, descripción, precio, cantidad)',
  detect(workbook: Workbook) {
    const first = workbook.sheets[0];
    return first && headerRow(first) !== null ? { status: 'match' } : { status: 'none' };
  },
  parse(workbook: Workbook) {
    const sheet = workbook.sheets[0];
    const header = headerRow(sheet)!;
    const rows: OrderRow[] = [];
    let block = 'Sin rubro';

    for (let row = header + 1; row <= sheet.maxRow; row += 1) {
      const code = sheet.text(row, 'A');
      const name = sheet.text(row, 'B');
      if (!code && !name) continue;
      const price = priceOf(sheet, row, 'C');
      const priceNote = sheet.cell(row, 'C') && price === null ? sheet.text(row, 'C') : '';
      const { quantity, unexpected } = readQuantity(sheet, row, 'D');
      const isArticle = !sheet.cell(row, 'D')?.hasFormula
        && Boolean(name) && (price !== null || Boolean(priceNote) || quantity !== null || unexpected !== undefined);
      if (!isArticle) {
        block = (name || code).replace(/^\/\s*/, '').replace(/\s+/g, ' ').trim() || block;
        continue;
      }
      rows.push({
        id: `0!D${row}`, sheet: 0, sheetName: sheet.name, block, row, cell: `D${row}`, code, name,
        price, priceStatus: price === null ? 'pending' : 'known',
        pricingNote: price === null ? 'Sin precio en la lista' : undefined,
        references: [], unit: 'units', originalQuantity: quantity, unexpected,
      });
    }
    return {
      rows, sheets: summarizeSheets(workbook, rows), list: {}, headerFields: [], pendingRules: [],
      notes: ['El total de la planilla del proveedor (H1) no se usa: el resumen se calcula con los renglones seleccionados.'],
    };
  },
};
