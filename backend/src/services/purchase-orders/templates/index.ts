import { AppError } from '../../../utils/appError';
import { Workbook } from '../xlsx';
import { biobellus } from './biobellus';
import { cannonNp } from './cannon-np';
import { docLista } from './doc-lista';
import { ehm } from './ehm';
import { ll1312 } from './ll1312';
import { TemplateMapping } from './types';

/**
 * Add a new supplier format here. Order does not matter: detection must match exactly one mapping.
 * Keep every released version registered: saved drafts reopen with the mapping version they were created with.
 */
export const TEMPLATES: TemplateMapping[] = [docLista, ehm, biobellus, ll1312, cannonNp];

export const TEMPLATE_REVIEW_MESSAGE =
  'Plantilla pendiente de revisión. Este archivo no coincide con ninguno de los formatos soportados, así que no se armó el pedido.';

export function getTemplate(id: string, version: number) {
  return TEMPLATES.find(template => template.id === id && template.version === version);
}

export function recognizeTemplate(workbook: Workbook) {
  const matches: TemplateMapping[] = [];
  const partial: string[] = [];
  for (const template of TEMPLATES) {
    const detection = template.detect(workbook);
    if (detection.status === 'match') matches.push(template);
    else if (detection.status === 'partial') partial.push(detection.reason);
  }
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new AppError(`Plantilla pendiente de revisión: el archivo coincide con más de un formato (${matches.map(match => match.label).join(', ')}).`, 422);
  }
  if (partial.length) throw new AppError(`Plantilla pendiente de revisión: ${partial[0]}`, 422);
  throw new AppError(TEMPLATE_REVIEW_MESSAGE, 422);
}
