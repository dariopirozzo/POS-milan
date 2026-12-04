import JSZip from 'jszip';
import { AppError } from '../../utils/appError';

export type CellValue =
  | { kind: 'empty' }
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'error'; value: string }
  | { kind: 'boolean'; value: boolean };

export type Cell = { value: CellValue; hasFormula: boolean };

export class SheetData {
  private rows = new Map<number, Map<number, Cell>>();
  private merges: { first: ReturnType<typeof splitCellRef>; last: ReturnType<typeof splitCellRef> }[] = [];
  maxRow = 0;

  constructor(readonly name: string, readonly path: string, readonly hidden = false) {}

  addMerge(first: string, last: string) {
    this.merges.push({ first: splitCellRef(first), last: splitCellRef(last) });
  }

  isMergedFollower(row: number, column: string) {
    const col = columnIndex(column);
    return this.merges.some(({ first, last }) =>
      row >= first.row && row <= last.row && col >= first.col && col <= last.col
      && (row !== first.row || col !== first.col));
  }

  set(row: number, col: number, cell: Cell) {
    let cells = this.rows.get(row);
    if (!cells) {
      cells = new Map();
      this.rows.set(row, cells);
    }
    cells.set(col, cell);
    if (row > this.maxRow) this.maxRow = row;
  }

  cell(row: number, col: string): Cell | undefined {
    return this.rows.get(row)?.get(columnIndex(col));
  }

  /** Visible text of a cell, trimmed. Numbers are rendered without exponent. */
  text(row: number, col: string): string {
    const value = this.cell(row, col)?.value;
    if (value?.kind === 'text') return value.value.trim();
    if (value?.kind === 'number') return String(value.value);
    return '';
  }

  number(row: number, col: string): number | null {
    const value = this.cell(row, col)?.value;
    return value?.kind === 'number' && Number.isFinite(value.value) ? value.value : null;
  }
}

export type Workbook = {
  sheets: SheetData[];
};

export function columnIndex(letters: string) {
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + char.charCodeAt(0) - 64;
  return index;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(text: string) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity: string) => {
    if (entity[0] !== '#') return entities[entity];
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return String.fromCodePoint(code);
  });
}

export function encodeXml(text: string) {
  return text.replace(/[&<>]/g, char => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'));
}

function readText(xml: string) {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let text = '';
  for (const match of withoutPhonetic.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) text += match[1] ?? '';
  return decodeXml(text);
}

async function readEntry(zip: JSZip, path: string) {
  const file = zip.file(path);
  if (!file) throw new AppError('El archivo no es un libro de Excel válido.', 422);
  return file.async('string');
}

function resolveTarget(target: string) {
  const clean = target.replace(/^\//, '');
  return clean.startsWith('xl/') ? clean : `xl/${clean}`;
}

function attribute(tag: string, name: string) {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : undefined;
}

export async function openWorkbook(buffer: Buffer): Promise<Workbook> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new AppError('El archivo no es un .xlsx válido.', 422);
  }
  if (!zip.file('xl/workbook.xml')) throw new AppError('El archivo no es un .xlsx válido.', 422);

  const workbookXml = await readEntry(zip, 'xl/workbook.xml');
  const relsXml = await readEntry(zip, 'xl/_rels/workbook.xml.rels');
  const relTargets = new Map<string, string>();
  for (const match of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attribute(match[0], 'Id');
    const target = attribute(match[0], 'Target');
    if (id && target) relTargets.set(id, resolveTarget(target));
  }

  const sharedStrings: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const sharedXml = await sharedFile.async('string');
    for (const match of sharedXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) sharedStrings.push(readText(match[1] ?? ''));
  }

  const sheets: SheetData[] = [];
  for (const match of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attribute(match[0], 'name');
    const relId = attribute(match[0], 'r:id');
    const path = relId ? relTargets.get(relId) : undefined;
    if (!name || !path) continue;
    const state = attribute(match[0], 'state');
    const sheet = new SheetData(name, path, state === 'hidden' || state === 'veryHidden');
    parseSheet(await readEntry(zip, path), sharedStrings, sheet);
    sheets.push(sheet);
  }
  return { sheets };
}

const rowPattern = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

export function splitCellRef(ref: string) {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!match) throw new AppError('Referencia de celda inválida.', 422);
  return { col: columnIndex(match[1]), row: Number(match[2]) };
}

function parseSheet(xml: string, sharedStrings: string[], sheet: SheetData) {
  for (const match of xml.matchAll(/<mergeCell\b[^>]*>/g)) {
    const ref = /^([A-Z]+[1-9]\d*):([A-Z]+[1-9]\d*)$/.exec(attribute(match[0], 'ref') ?? '');
    if (ref) sheet.addMerge(ref[1], ref[2]);
  }
  const dataStart = xml.indexOf('<sheetData');
  const body = dataStart >= 0 ? xml.slice(dataStart) : '';
  for (const rowMatch of body.matchAll(rowPattern)) {
    const rowNumber = Number(attribute(rowMatch[1], 'r'));
    if (!rowNumber || !rowMatch[2]) continue;
    for (const cellMatch of rowMatch[2].matchAll(cellPattern)) {
      const attrs = cellMatch[1];
      const ref = attribute(attrs, 'r');
      const inner = cellMatch[2];
      if (!ref || !inner) continue;
      const type = attribute(attrs, 't');
      const hasFormula = /<f\b/.test(inner);
      const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value: CellValue = { kind: 'empty' };
      if (type === 'inlineStr') value = { kind: 'text', value: readText(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '') };
      else if (raw !== undefined) {
        if (type === 's') value = { kind: 'text', value: sharedStrings[Number(raw)] ?? '' };
        else if (type === 'str') value = { kind: 'text', value: decodeXml(raw) };
        else if (type === 'e') value = { kind: 'error', value: decodeXml(raw) };
        else if (type === 'b') value = { kind: 'boolean', value: raw === '1' };
        else if (raw !== '') value = { kind: 'number', value: Number(raw) };
      }
      if (value.kind !== 'empty' || hasFormula) sheet.set(rowNumber, splitCellRef(ref).col, { value, hasFormula });
    }
  }
}

export type CellEdit =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'clear' };

function buildCell(ref: string, attrs: string, edit: CellEdit) {
  const kept = attrs
    .replace(/(?:^|\s)r="[^"]*"/, '')
    .replace(/(?:^|\s)t="[^"]*"/, '')
    .trim();
  const open = `<c r="${ref}"${kept ? ` ${kept}` : ''}`;
  if (edit.kind === 'clear') return `${open}/>`;
  if (edit.kind === 'number') return `${open}><v>${edit.value}</v></c>`;
  const space = /^\s|\s$/.test(edit.value) ? ' xml:space="preserve"' : '';
  return `${open} t="inlineStr"><is><t${space}>${encodeXml(edit.value)}</t></is></c>`;
}

function patchRow(rowXml: string, edits: Map<string, CellEdit>) {
  const openEnd = rowXml.indexOf('>');
  const selfClosing = rowXml[openEnd - 1] === '/';
  const head = rowXml.slice(0, selfClosing ? openEnd - 1 : openEnd);
  const inner = selfClosing ? '' : rowXml.slice(openEnd + 1, rowXml.lastIndexOf('</row>'));
  const cells: { col: number; xml: string }[] = [];
  const pending = new Map(edits);

  for (const match of inner.matchAll(cellPattern)) {
    const ref = attribute(match[1], 'r')!;
    const edit = pending.get(ref);
    if (edit) {
      if (/<f\b/.test(match[2] ?? '')) throw new AppError(`La celda ${ref} contiene una fórmula y no se puede editar.`, 409);
      pending.delete(ref);
      cells.push({ col: splitCellRef(ref).col, xml: buildCell(ref, match[1], edit) });
    } else {
      cells.push({ col: splitCellRef(ref).col, xml: match[0] });
    }
  }
  const inserted = pending.size > 0;
  for (const [ref, edit] of pending) cells.push({ col: splitCellRef(ref).col, xml: buildCell(ref, '', edit) });
  cells.sort((a, b) => a.col - b.col);
  // A stale "spans" hint is tolerated by Excel, but a cell outside it is safer without the hint.
  const nextHead = inserted ? head.replace(/\s+spans="[^"]*"/, '') : head;
  return `${nextHead}>${cells.map(cell => cell.xml).join('')}</row>`;
}

export function patchSheetXml(xml: string, edits: Map<string, CellEdit>) {
  const byRow = new Map<number, Map<string, CellEdit>>();
  for (const [ref, edit] of edits) {
    const { row } = splitCellRef(ref);
    const group = byRow.get(row) ?? new Map<string, CellEdit>();
    group.set(ref, edit);
    byRow.set(row, group);
  }
  const done = new Set<number>();
  const patched = xml.replace(rowPattern, (rowXml, attrs: string) => {
    const rowNumber = Number(attribute(attrs, 'r'));
    const group = byRow.get(rowNumber);
    if (!group) return rowXml;
    done.add(rowNumber);
    return patchRow(rowXml, group);
  });
  for (const row of byRow.keys()) {
    if (!done.has(row)) throw new AppError(`La fila ${row} ya no existe en el archivo original.`, 409);
  }
  return patched;
}

export function forceRecalculation(workbookXml: string) {
  if (/<calcPr\b/.test(workbookXml)) {
    return workbookXml.replace(/<calcPr\b([^>]*?)(\/?)>/, (_match, attrs: string, close: string) => {
      const clean = attrs.replace(/\s+fullCalcOnLoad="[^"]*"/, '');
      return `<calcPr${clean} fullCalcOnLoad="1"${close}>`;
    });
  }
  return workbookXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
}

/**
 * Applies cell edits directly on the original package. Every other entry
 * (styles, drawings, printer settings, thumbnails, calcChain) is copied as-is.
 */
export async function exportWorkbook(buffer: Buffer, editsBySheet: Map<string, Map<string, CellEdit>>) {
  const zip = await JSZip.loadAsync(buffer);
  for (const [path, edits] of editsBySheet) {
    if (!edits.size) continue;
    const file = zip.file(path);
    if (!file) throw new AppError('El archivo original ya no contiene una hoja requerida.', 409);
    zip.file(path, patchSheetXml(await file.async('string'), edits), { createFolders: false });
  }
  const workbookFile = zip.file('xl/workbook.xml');
  if (workbookFile) zip.file('xl/workbook.xml', forceRecalculation(await workbookFile.async('string')), { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
