import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { IPurchaseOrderDraft, PurchaseOrderDraft } from '../../models/PurchaseOrderDraft';
import { AppError } from '../../utils/appError';
import { getTemplate, recognizeTemplate } from './templates';
import { MAX_QUANTITY, OrderRow, ParsedOrder, TemplateMapping } from './templates/types';
import { CellEdit, Workbook, exportWorkbook, openWorkbook } from './xlsx';

export const MAX_FILE_BYTES = 12 * 1024 * 1024;

type Parsed = { workbook: Workbook; template: TemplateMapping; order: ParsedOrder; rowsById: Map<string, OrderRow> };

// Original files are immutable, so a parsed draft can be reused until it is evicted.
const cache = new Map<string, Parsed>();
const CACHE_SIZE = 6;

function remember(key: string, parsed: Parsed) {
  cache.delete(key);
  cache.set(key, parsed);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
}

function objectId(value: string) {
  if (!Types.ObjectId.isValid(value) || String(new Types.ObjectId(value)) !== value) throw new AppError('Pedido no encontrado', 404);
  return new Types.ObjectId(value);
}

async function parseFile(buffer: Buffer, template?: TemplateMapping): Promise<Parsed> {
  const workbook = await openWorkbook(buffer);
  const mapping = template ?? recognizeTemplate(workbook);
  const order = mapping.parse(workbook);
  if (!order.rows.length) throw new AppError('Plantilla pendiente de revisión: se reconoció el formato pero no se encontró ningún artículo.', 422);
  return { workbook, template: mapping, order, rowsById: new Map(order.rows.map(row => [row.id, row])) };
}

async function loadDraft(businessId: string, id: string, withFile = false) {
  const query = PurchaseOrderDraft.findOne({ _id: objectId(id), businessId: objectId(businessId) });
  if (withFile) query.select('+originalFile');
  const draft = await query;
  if (!draft) throw new AppError('Pedido no encontrado', 404);
  return draft;
}

async function parsedFor(draft: IPurchaseOrderDraft) {
  const key = String(draft._id);
  const hit = cache.get(key);
  if (hit) {
    remember(key, hit);
    return hit;
  }
  const template = getTemplate(draft.templateId, draft.templateVersion);
  if (!template) throw new AppError('El pedido se creó con una versión de plantilla que ya no está disponible.', 409);
  let file = draft.originalFile;
  if (!file) file = (await PurchaseOrderDraft.findById(draft._id).select('+originalFile'))!.originalFile;
  const parsed = await parseFile(file, template);
  remember(key, parsed);
  return parsed;
}

/** Override first, then the choice made for the quantities that came in the file. */
export function effectiveQuantity(row: OrderRow, draft: Pick<IPurchaseOrderDraft, 'baseline' | 'quantities'>) {
  const override = draft.quantities.get(row.id);
  if (override !== undefined) return { quantity: override > 0 ? override : null, unexpected: undefined };
  if (draft.baseline === 'empty') return { quantity: null, unexpected: undefined };
  return { quantity: row.originalQuantity, unexpected: row.unexpected };
}

function countOrdered(parsed: Parsed, draft: IPurchaseOrderDraft) {
  return parsed.order.rows.filter(row => effectiveQuantity(row, draft).quantity !== null).length;
}

function headerValue(parsed: Parsed, draft: IPurchaseOrderDraft, fieldId: string) {
  return draft.headerValues.get(fieldId) ?? parsed.order.headerFields.find(field => field.id === fieldId)?.value ?? '';
}

function serialize(draft: IPurchaseOrderDraft, parsed: Parsed) {
  return {
    id: String(draft._id),
    fileName: draft.fileName,
    template: { id: parsed.template.id, version: draft.templateVersion, label: parsed.template.label },
    list: { label: draft.list?.label, validity: draft.list?.validity },
    baseline: draft.baseline,
    preloadedCount: draft.preloadedCount,
    updatedAt: draft.updatedAt.toISOString(),
    createdAt: draft.createdAt.toISOString(),
    sheets: parsed.order.sheets,
    pendingRules: parsed.order.pendingRules,
    notes: parsed.order.notes,
    headerFields: parsed.order.headerFields.map(field => ({ ...field, value: headerValue(parsed, draft, field.id) })),
    rows: parsed.order.rows.map(row => {
      const { quantity, unexpected } = effectiveQuantity(row, draft);
      const { originalQuantity: _original, unexpected: _raw, ...rest } = row;
      return { ...rest, quantity, unexpected };
    }),
  };
}

export async function createDraft(businessId: string, fileName: string, buffer: Buffer) {
  if (!buffer.length) throw new AppError('Subí un archivo .xlsx.', 400);
  if (buffer.length > MAX_FILE_BYTES) throw new AppError('El archivo supera el tamaño máximo de 12 MB.', 413);
  const name = fileName.trim().replace(/[\\/\u0000-\u001f]/g, '_');
  if (!/\.xlsx$/i.test(name)) throw new AppError('El archivo tiene que ser un .xlsx.', 400);

  const parsed = await parseFile(buffer);
  const preloadedCount = parsed.order.rows.filter(row => row.originalQuantity !== null || row.unexpected !== undefined).length;
  const draft = await PurchaseOrderDraft.create({
    businessId: objectId(businessId),
    fileName: name,
    originalFile: buffer,
    fileSize: buffer.length,
    fileHash: createHash('sha256').update(buffer).digest('hex'),
    templateId: parsed.template.id,
    templateVersion: parsed.template.version,
    list: parsed.order.list,
    baseline: preloadedCount ? 'undecided' : 'keep',
    preloadedCount,
  });
  remember(String(draft._id), parsed);
  return serialize(draft, parsed);
}

export async function listDrafts(businessId: string) {
  const drafts = await PurchaseOrderDraft.find({ businessId: objectId(businessId) }).sort({ updatedAt: -1 }).limit(100).lean();
  return drafts.map(draft => ({
    id: String(draft._id),
    fileName: draft.fileName,
    list: { label: draft.list?.label, validity: draft.list?.validity },
    templateId: draft.templateId,
    orderedLines: draft.orderedLines,
    preloadedCount: draft.preloadedCount,
    baseline: draft.baseline,
    updatedAt: draft.updatedAt.toISOString(),
    createdAt: draft.createdAt.toISOString(),
  }));
}

export async function getDraft(businessId: string, id: string) {
  const draft = await loadDraft(businessId, id);
  return serialize(draft, await parsedFor(draft));
}

export async function deleteDraft(businessId: string, id: string) {
  const result = await PurchaseOrderDraft.deleteOne({ _id: objectId(id), businessId: objectId(businessId) });
  if (!result.deletedCount) throw new AppError('Pedido no encontrado', 404);
  cache.delete(id);
}

async function persistOrdered(businessId: string, id: string, parsed: Parsed) {
  const fresh = await loadDraft(businessId, id);
  await PurchaseOrderDraft.updateOne({ _id: fresh._id }, { $set: { orderedLines: countOrdered(parsed, fresh) } });
}

export async function chooseBaseline(businessId: string, id: string, mode: 'keep' | 'empty') {
  const draft = await loadDraft(businessId, id);
  if (draft.baseline !== 'undecided' && draft.baseline !== mode) {
    throw new AppError('Ya elegiste cómo empezar este pedido.', 409);
  }
  const updated = await PurchaseOrderDraft.findOneAndUpdate(
    { _id: draft._id, baseline: { $in: ['undecided', mode] } },
    { $set: { baseline: mode, quantities: {} } }, { new: true },
  );
  if (!updated) throw new AppError('Ya elegiste cómo empezar este pedido.', 409);
  const parsed = await parsedFor(updated);
  await persistOrdered(businessId, id, parsed);
  return serialize(await loadDraft(businessId, id), parsed);
}

export async function saveQuantities(businessId: string, id: string, items: { rowId: string; quantity: number }[]) {
  const draft = await loadDraft(businessId, id);
  if (draft.baseline === 'undecided') throw new AppError('Elegí si continuás con las cantidades del archivo o empezás vacío.', 409);
  const parsed = await parsedFor(draft);
  const set: Record<string, number> = {};
  for (const { rowId, quantity } of items) {
    if (!parsed.rowsById.has(rowId)) throw new AppError('Uno de los renglones no pertenece a este pedido.', 400);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
      throw new AppError(`La cantidad tiene que ser un número entero entre 0 y ${MAX_QUANTITY}.`, 400);
    }
    set[`quantities.${rowId}`] = quantity;
  }
  if (!Object.keys(set).length) return { orderedLines: draft.orderedLines, updatedAt: draft.updatedAt.toISOString() };
  const updated = await PurchaseOrderDraft.findOneAndUpdate({ _id: draft._id, businessId: draft.businessId }, { $set: set }, { new: true });
  if (!updated) throw new AppError('Pedido no encontrado', 404);
  const orderedLines = countOrdered(parsed, updated);
  await PurchaseOrderDraft.updateOne({ _id: updated._id }, { $set: { orderedLines } });
  return { orderedLines, updatedAt: updated.updatedAt.toISOString() };
}

export async function saveHeaderFields(businessId: string, id: string, fields: { id: string; value: string }[]) {
  const draft = await loadDraft(businessId, id);
  const parsed = await parsedFor(draft);
  const set: Record<string, string> = {};
  for (const { id: fieldId, value } of fields) {
    const field = parsed.order.headerFields.find(item => item.id === fieldId);
    if (!field) throw new AppError('Uno de los campos no pertenece a este pedido.', 400);
    const clean = value.replace(/[\u0000-\u001f]/g, ' ').trim();
    if (clean.length > field.maxLength) throw new AppError(`${field.label} supera los ${field.maxLength} caracteres.`, 400);
    set[`headerValues.${fieldId}`] = clean;
  }
  if (Object.keys(set).length) await PurchaseOrderDraft.updateOne({ _id: draft._id, businessId: draft.businessId }, { $set: set });
  return { ok: true };
}

export function buildEdits(parsed: Parsed, draft: IPurchaseOrderDraft) {
  const bySheet = new Map<string, Map<string, CellEdit>>();
  const add = (sheet: number, ref: string, edit: CellEdit) => {
    const path = parsed.workbook.sheets[sheet].path;
    const edits = bySheet.get(path) ?? new Map<string, CellEdit>();
    edits.set(ref, edit);
    bySheet.set(path, edits);
  };

  for (const row of parsed.order.rows) {
    const hadContent = row.originalQuantity !== null || row.unexpected !== undefined;
    const override = draft.quantities.get(row.id);
    if (override !== undefined) {
      if (override > 0) {
        if (override !== row.originalQuantity || row.unexpected !== undefined) add(row.sheet, row.cell, { kind: 'number', value: override });
      } else if (hadContent) add(row.sheet, row.cell, { kind: 'clear' });
    } else if (draft.baseline === 'empty' && hadContent) {
      add(row.sheet, row.cell, { kind: 'clear' });
    }
  }
  for (const field of parsed.order.headerFields) {
    const value = headerValue(parsed, draft, field.id);
    if (value === field.value) continue;
    const text = field.prefix ? (value ? `${field.prefix} ${value}` : field.prefix) : value;
    add(field.sheet, field.cell, text ? { kind: 'text', value: text } : { kind: 'clear' });
  }
  return bySheet;
}

export async function buildDownload(businessId: string, id: string) {
  const draft = await loadDraft(businessId, id, true);
  if (draft.baseline === 'undecided') throw new AppError('Elegí si continuás con las cantidades del archivo o empezás vacío.', 409);
  const parsed = await parsedFor(draft);
  const buffer = await exportWorkbook(draft.originalFile, buildEdits(parsed, draft));
  return { fileName: draft.fileName, buffer };
}
