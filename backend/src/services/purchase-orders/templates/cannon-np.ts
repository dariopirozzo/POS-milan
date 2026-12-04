import { SheetData, Workbook } from '../xlsx';
import { findRow, HeaderField, matchesLabel, normalize, OrderRow, readQuantity, summarizeSheets, TemplateMapping } from './types';

const pairs = [['A', 'B'], ['C', 'D'], ['E', 'F'], ['G', 'H']] as const;
const productPattern = /^(?:(EDC)\s+)?(\d+\s*\/\s*\d+)\s*(.*)$/i;
const observationsPattern = /^(OBSERVACIONES\s*:)\s*(.*)$/i;
const header = [
  { id: 'date', label: 'Fecha', row: 2, col: 'B', maxLength: 10, marker: ['A', /^fecha\s*:$/] },
  { id: 'company', label: 'Razón social', row: 1, col: 'D', maxLength: 80, marker: ['C', /^razon social\s*:$/] },
  { id: 'area', label: 'Zona', row: 1, col: 'E', maxLength: 30, inline: /^(ZONA\s*:)\s*(.*)$/i },
  { id: 'customer', label: 'N.º de cliente', row: 1, col: 'G', maxLength: 20, marker: ['F', /^clte\s*n[º°o.]\.?\s*:\s*$/] },
  { id: 'branch', label: 'Sucursal', row: 1, col: 'H', maxLength: 8, inline: /^(SUC\.?\s*:?(?=\s|$))\s*(.*)$/i },
  { id: 'address', label: 'Domicilio', row: 2, col: 'D', maxLength: 80, marker: ['C', /^domicilio\s*:$/] },
  { id: 'purchaseOrder', label: 'N.º de orden de compra', row: 2, col: 'F', maxLength: 24, marker: ['E', /^ord\.\/c\.\s*n[º°o.]\.?\s*:\s*$/] },
  { id: 'terms', label: 'Condición', row: 2, col: 'H', maxLength: 24, marker: ['G', /^condicion\s*:$/] },
  { id: 'priceList', label: 'Lista', row: 3, col: 'B', maxLength: 20, marker: ['A', /^lista\s*:?$/] },
  { id: 'city', label: 'Localidad', row: 3, col: 'D', maxLength: 45, marker: ['C', /^localidad\s*:$/] },
  { id: 'carrier', label: 'Enviar por', row: 3, col: 'F', maxLength: 45, marker: ['E', /^enviar por\s*:$/] },
] as const;

function locate(workbook: Workbook) {
  const index = workbook.sheets.findIndex(sheet => !sheet.hidden && normalize(sheet.name) === 'np');
  return { index, sheet: workbook.sheets[index] };
}

function section(sheet: SheetData, name: string, from: number) {
  return findRow(sheet, row => normalize(sheet.text(row, 'A')).replace(/ /g, '') === name, from, sheet.maxRow);
}

function footerRow(sheet: SheetData, from: number) {
  return findRow(sheet, row => matchesLabel(sheet, row, 'A', 'Informe cobranza factura anterior')
    && matchesLabel(sheet, row, 'E', 'Forma de pago'), from, sheet.maxRow);
}

function readHeader(sheet: SheetData, index: number, footer: number): HeaderField[] {
  const fields: HeaderField[] = [];
  const add = (id: string, label: string, row: number, col: string, maxLength: number, inline?: RegExp) => {
    if (sheet.cell(row, col)?.hasFormula || sheet.isMergedFollower(row, col)) return;
    const text = sheet.text(row, col);
    const match = inline?.exec(text);
    fields.push({ id, label, sheet: index, cell: `${col}${row}`, maxLength,
      value: match ? match[2] : text, prefix: match?.[1] });
  };
  for (const field of header) {
    add(field.id, field.label, field.row, field.col, field.maxLength, 'inline' in field ? field.inline : undefined);
  }
  add('payment', 'Forma de pago', footer + 2, 'E', 40);
  add('observations', 'Observaciones', footer + 3, 'A', 250, observationsPattern);
  return fields;
}

function readSection(sheet: SheetData, index: number, start: number, end: number, sectionName: string) {
  const rows: OrderRow[] = [];
  const families = pairs.map(() => '');
  for (let row = start; row < end; row += 1) {
    pairs.forEach(([descriptionCol, quantityCol], pair) => {
      const description = sheet.text(row, descriptionCol).replace(/\s+/g, ' ');
      if (!description) return;
      const product = productPattern.exec(description);
      if (!product) {
        if (!/^(?:linea |subtotal$|total$|of\.|fc\.)/i.test(description)) families[pair] = description;
        return;
      }
      if (sheet.cell(row, quantityCol)?.hasFormula || sheet.isMergedFollower(row, quantityCol)) return;
      const code = product[2].replace(/\s/g, '');
      const detail = [product[1], product[3]].filter(Boolean).join(' ');
      const family = families[pair];
      const cell = `${quantityCol}${row}`;
      const { quantity, unexpected } = readQuantity(sheet, row, quantityCol);
      rows.push({
        id: `${index}!${cell}`, sheet: index, sheetName: sheet.name, cell, row, code,
        name: [family, detail].filter(Boolean).join(' · ') || code,
        block: family ? `${sectionName} · ${family}` : sectionName,
        price: null, priceStatus: 'pending', references: [],
        unit: 'unconfirmed', originalQuantity: quantity, unexpected,
      });
    });
  }
  return rows;
}

export const cannonNp: TemplateMapping = {
  id: 'cannon-np',
  version: 1,
  label: 'Nota de pedido · Fragancias Cannon',
  detect(workbook) {
    const { sheet } = locate(workbook);
    if (!sheet || !matchesLabel(sheet, 1, 'A', 'Fragancias Cannon')) return { status: 'none' };
    const regular = section(sheet, 'lineasregulares', 4);
    const premium = regular === null ? null : section(sheet, 'lineaspremium', regular + 1);
    const footer = premium === null ? null : footerRow(sheet, premium + 1);
    const validHeader = header.every(field => {
      if (sheet.cell(field.row, field.col)?.hasFormula || sheet.isMergedFollower(field.row, field.col)) return false;
      if ('inline' in field) return field.inline.test(sheet.text(field.row, field.col));
      const [col, marker] = field.marker;
      return marker.test(normalize(sheet.text(field.row, col)));
    });
    if (validHeader && footer !== null && observationsPattern.test(sheet.text(footer + 3, 'A'))) return { status: 'match' };
    return { status: 'partial', reason: 'La hoja NP de Fragancias Cannon tiene un encabezado, secciones o pie de pedido diferentes.' };
  },
  parse(workbook) {
    const { sheet, index } = locate(workbook);
    const regular = section(sheet, 'lineasregulares', 4)!;
    const premium = section(sheet, 'lineaspremium', regular + 1)!;
    const footer = footerRow(sheet, premium + 1)!;
    const rows = [
      ...readSection(sheet, index, regular + 1, premium, 'Regulares'),
      ...readSection(sheet, index, premium + 1, footer, 'Premium'),
    ];
    return {
      rows, sheets: summarizeSheets(workbook, rows), list: { label: 'Fragancias Cannon' },
      headerFields: readHeader(sheet, index, footer),
      pendingRules: ['La nota de pedido no incluye precios ni especifica la unidad de pedido.'],
      notes: [],
    };
  },
};
