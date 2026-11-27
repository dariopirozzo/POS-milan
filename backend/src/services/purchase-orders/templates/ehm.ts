import { Detection, OrderRow, TemplateMapping, findRow, matchesLabel, priceOf, readQuantity, summarizeSheets } from './types';
import { SheetData, Workbook } from '../xlsx';

export const EHM_ID = 'ehm-representaciones';

/** Price decision still open: the Cuvage nail polish table has no price column. */
const CUVAGE_PRICE: number | null = null;

function listHeader(sheet: SheetData) {
  return findRow(sheet, row =>
    matchesLabel(sheet, row, 'A', 'Codigo') && matchesLabel(sheet, row, 'B', 'Pedido')
    && matchesLabel(sheet, row, 'C', 'Descripcion') && matchesLabel(sheet, row, 'D', 'P. Final')
    && matchesLabel(sheet, row, 'F', 'P. Sugerido'), 1, 40);
}

function sideBySideHeader(sheet: SheetData) {
  return findRow(sheet, row =>
    matchesLabel(sheet, row, 'A', 'Codigo Art-Tono') && matchesLabel(sheet, row, 'B', 'Pedido')
    && matchesLabel(sheet, row, 'D', 'Precio C/IVA')
    && matchesLabel(sheet, row, 'H', 'Codigo') && matchesLabel(sheet, row, 'J', 'Pedido'), 1, 10);
}

function structure(workbook: Workbook) {
  return {
    lists: workbook.sheets.flatMap((sheet, index) => {
      const header = listHeader(sheet);
      return header === null ? [] : [{ index, header }];
    }),
    sideBySide: workbook.sheets.flatMap((sheet, index) => {
      const header = sideBySideHeader(sheet);
      return header === null ? [] : [{ index, header }];
    }),
  };
}

function parseList(sheet: SheetData, index: number, header: number, rows: OrderRow[]) {
  let block = sheet.name;
  let rollups = 0;
  for (let row = header + 1; row <= sheet.maxRow; row += 1) {
    const code = sheet.text(row, 'A');
    const name = sheet.text(row, 'C');
    const price = priceOf(sheet, row, 'D');
    if (!name || price === null || !code) {
      const title = name || code;
      if (title && sheet.number(row, 'D') === null && !sheet.text(row, 'D') && !/^(total|otros)/i.test(title)) block = title.replace(/\s+/g, ' ');
      continue;
    }
    // Some PRODUCTOS rows add up the tones ordered in COLORACION; editing them would overwrite that formula.
    if (sheet.cell(row, 'B')?.hasFormula) {
      rollups += 1;
      continue;
    }
    const { quantity, unexpected } = readQuantity(sheet, row, 'B');
    const suggested = priceOf(sheet, row, 'F');
    const noteText = sheet.text(row, 'G');
    rows.push({
      id: `${index}!B${row}`, sheet: index, sheetName: sheet.name, block, row, cell: `B${row}`, code, name,
      price, priceStatus: 'known',
      // Column G also carries barcodes; only text with letters or symbols is a commercial notice.
      notice: /\D/.test(noteText) ? noteText : undefined,
      references: suggested !== null ? [{ label: 'P. sugerido (venta)', value: suggested }] : [],
      unit: 'units', originalQuantity: quantity, unexpected,
    });
  }
  return rollups;
}

function parseSideBySide(sheet: SheetData, index: number, header: number, rows: OrderRow[]) {
  let block = 'IDI Make Up';
  for (let row = header + 1; row <= sheet.maxRow; row += 1) {
    const code = sheet.text(row, 'A');
    const name = sheet.text(row, 'C');
    const price = priceOf(sheet, row, 'D');
    if (code && name && price !== null) {
      if (!sheet.cell(row, 'B')?.hasFormula) {
        const { quantity, unexpected } = readQuantity(sheet, row, 'B');
        const notice = sheet.text(row, 'F');
        rows.push({
          id: `${index}!B${row}`, sheet: index, sheetName: sheet.name, block, row, cell: `B${row}`, code, name,
          price, priceStatus: 'known', notice: notice || undefined, references: [], unit: 'units',
          originalQuantity: quantity, unexpected,
        });
      }
    } else if (code && !name && price === null) {
      block = code.replace(/\s+/g, ' ');
    }

    const polishCode = sheet.text(row, 'H');
    const polishName = sheet.text(row, 'I');
    if (polishCode && polishName && !sheet.cell(row, 'J')?.hasFormula) {
      const { quantity, unexpected } = readQuantity(sheet, row, 'J');
      const collection = sheet.text(row, 'K');
      rows.push({
        id: `${index}!J${row}`, sheet: index, sheetName: sheet.name, block: 'Esmaltes Cuvage', row, cell: `J${row}`,
        code: polishCode, name: polishName, price: CUVAGE_PRICE,
        priceStatus: CUVAGE_PRICE === null ? 'pending' : 'known',
        pricingNote: CUVAGE_PRICE === null ? 'La lista no informa precio para los esmaltes Cuvage' : undefined,
        notice: collection ? `Colección ${collection}` : undefined,
        references: [], unit: 'units', originalQuantity: quantity, unexpected,
      });
    }
  }
}

/**
 * Three sheets. PRODUCTOS and COLORACION share one layout (B order, D final price, F suggested resale price).
 * The third sheet has two tables side by side: IDI Make Up (order in B) and Cuvage nail polish (order in J).
 */
export const ehm: TemplateMapping = {
  id: EHM_ID,
  version: 1,
  label: 'Lista de precios con pedido por hoja (3 hojas)',
  detect(workbook: Workbook): Detection {
    const { lists, sideBySide } = structure(workbook);
    if (!lists.length && !sideBySide.length) return { status: 'none' };
    if (lists.length === 2 && sideBySide.length === 1) return { status: 'match' };
    // A single-layout list with a pedido column is not enough to claim the whole workbook was understood.
    return { status: 'partial', reason: 'Faltan bloques que esta plantilla necesita (hojas de productos, coloración o IDI/Cuvage).' };
  },
  parse(workbook: Workbook) {
    const { lists, sideBySide } = structure(workbook);
    const rows: OrderRow[] = [];
    let rollups = 0;
    for (const { index, header } of lists) rollups += parseList(workbook.sheets[index], index, header, rows);
    for (const { index, header } of sideBySide) parseSideBySide(workbook.sheets[index], index, header, rows);

    const first = workbook.sheets[lists[0].index];
    const notes = ['El precio sugerido es el precio de venta al público; no se usa como costo.'];
    if (rollups) notes.push(`${rollups} renglones de PRODUCTOS suman los tonos pedidos en COLORACION y no se editan acá; cargá esos tonos en la hoja COLORACION.`);
    return {
      rows, sheets: summarizeSheets(workbook, rows),
      list: { label: first.text(4, 'A') || undefined },
      headerFields: [],
      pendingRules: ['Valorización de los esmaltes Cuvage: la lista no informa su precio.'],
      notes,
    };
  },
};
