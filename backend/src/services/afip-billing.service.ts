import { Types } from 'mongoose';
import { ArcaServiceNames, Voucher } from '@arcasdk/core';
import { ArcaAttempt, type ArcaVoucher } from '../models/ArcaAttempt';
import type { IBusiness } from '../models/Business';
import type { VatTreatment } from '../models/Product';
import { AppError } from '../utils/appError';
import { CONSUMER_IDENTIFICATION_MINIMUM, FISCAL_IVA_LABELS, INVOICE_A_CONDITIONS, INVOICE_B_CONDITIONS, isValidFiscalDocument } from '../utils/fiscal-recipient';
import type { SaleTicketPayload } from '../utils/receipt';
import { roundAmount, type FiscalInvoice } from '../utils/sales';
import { getArcaConnection, getArcaEnvironment, getArcaSalesPoints, type ArcaSalesOrigin } from './arca-client';

type Connection = ReturnType<typeof getArcaConnection> & {
  pointOfSale: number;
  issuer?: Pick<IBusiness, 'address' | 'grossIncomeRegistration' | 'activityStartDate'>;
};
type ArcaMessage = { Code?: number; Msg?: string };
type ConsultedVoucher = Pick<ArcaVoucher,
  'PtoVta' | 'CbteTipo' | 'CbteDesde' | 'CbteHasta' | 'CbteFch' | 'DocTipo' | 'DocNro' |
  'Concepto' | 'CondicionIVAReceptorId' | 'ImpTotal' | 'ImpNeto' | 'ImpIVA' | 'ImpTotConc' |
  'ImpOpEx' | 'ImpTrib' | 'MonId' | 'MonCotiz'
> & {
  Resultado?: string;
  CodAutorizacion?: string;
  FchVto?: string;
  EmisionTipo?: string;
  Iva?: { AlicIva?: NonNullable<ArcaVoucher['Iva']> };
  Tributos?: { Tributo?: NonNullable<ArcaVoucher['Tributos']> };
  CbtesAsoc?: { CbteAsoc?: NonNullable<ArcaVoucher['CbtesAsoc']> };
  Observaciones?: { Obs?: ArcaMessage[] };
};

const REPLAY_DELAY_MS = 120_000;
const ARCA_RESPONSE_TIMEOUT_MS = 20_000;
const creditNoteTypes = new Map([[1, 3], [6, 8], [11, 13], [51, 53]]);
export type CreditableInvoice = Pick<FiscalInvoice,
  'provider' | 'issuerCuit' | 'pointOfSale' | 'voucherType' | 'voucherNumber' | 'cae' | 'total' | 'fiscalDate'
> & Partial<Pick<FiscalInvoice, 'documentType' | 'documentNumber'>>;

export function creditNoteOperationKey(saleId: string) {
  return `credit-note:${saleId}`;
}

export function canCreditInvoice<T extends CreditableInvoice>(invoice?: T | null): invoice is T {
  return invoice?.provider === 'arca' && /^\d{14}$/.test(invoice.cae) && Number(invoice.cae) > 0 &&
    creditNoteTypes.has(invoice.voucherType);
}

const fiscalDay = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  year: 'numeric', month: '2-digit', day: '2-digit',
});

function formatFiscalDate(date: Date) {
  const parts = Object.fromEntries(fiscalDay.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}${parts.month}${parts.day}`;
}

function isoDate(date: string) {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

function resolveReceiver(customer?: SaleTicketPayload['customer']) {
  const condition = customer?.conditionIvaReceptorId ?? 5;
  const type = customer?.documentType;
  const number = Number(String(customer?.documentNumber ?? '').replace(/\D/g, ''));
  if ((type === 80 && number !== 23000000000 || type === 96) &&
      !isValidFiscalDocument(type, String(customer?.documentNumber ?? ''))) {
    throw new AppError(
      type === 80 ? 'CUIT del receptor inválido. Verificá los 11 dígitos con su constancia.'
        : 'DNI del receptor inválido. Ingresá el DNI de 7 u 8 dígitos.',
      400,
    );
  }
  if (type && Number.isSafeInteger(number) && number > 0) {
    return { DocTipo: type, DocNro: number, CondicionIVAReceptorId: condition };
  }
  if (condition !== 5 || number > 0 || (type && type !== 99)) {
    throw new AppError('Completá el tipo y número de documento del receptor', 400);
  }
  return { DocTipo: 99, DocNro: 0, CondicionIVAReceptorId: 5 };
}

function resolveVoucherType(receiver: ReturnType<typeof resolveReceiver>) {
  switch (process.env.ARCA_ISSUER_VAT) {
    case 'monotributo':
      return 11;
    case 'ri': {
      if (INVOICE_B_CONDITIONS.includes(receiver.CondicionIVAReceptorId)) return 6;
      if (INVOICE_A_CONDITIONS.includes(receiver.CondicionIVAReceptorId) && receiver.DocTipo === 80) {
        const type = Number(process.env.ARCA_INVOICE_A_TYPE);
        if (type === 1 || type === 51) return type;
        throw new AppError('Configurá el código de factura A habilitado para el emisor', 503);
      }
      throw new AppError('Revisá el CUIT y la condición de IVA del receptor para facturar', 400);
    }
    default:
      throw new AppError('Configurá la condición fiscal del emisor en ARCA_ISSUER_VAT', 503);
  }
}

const wsfeVatIds = new Map<number, number>([[0, 3], [10.5, 4], [21, 5], [27, 6], [5, 8], [2.5, 9]]);
const vatRateById = new Map(Array.from(wsfeVatIds, ([rate, id]) => [id, rate]));

function voucherAmounts(total: number, voucherType: number, taxRate: number, items: SaleTicketPayload['items'] = []) {
  const common = { ImpTotal: total, ImpTotConc: 0, ImpNeto: total, ImpOpEx: 0, ImpIVA: 0, ImpTrib: 0 };
  if (voucherType === 11) return common;

  const grossByTreatment = new Map<VatTreatment, number>();
  for (const item of items) {
    const treatment = (item.vatTreatment ?? taxRate) as VatTreatment;
    grossByTreatment.set(treatment, (grossByTreatment.get(treatment) ?? 0) + Math.round(item.lineTotal * 100));
  }
  if (!grossByTreatment.size) grossByTreatment.set(taxRate as VatTreatment, Math.round(total * 100));
  const grossSubtotal = Array.from(grossByTreatment.values()).reduce((sum, amount) => sum + amount, 0);
  if (grossSubtotal <= 0) throw new AppError('La base imponible de la venta debe ser positiva', 400);

  const totalCents = Math.round(total * 100);
  let grossSoFar = 0;
  let allocated = 0;
  let net = 0;
  let vat = 0;
  let exempt = 0;
  let untaxed = 0;
  const aliquots: NonNullable<ArcaVoucher['Iva']> = [];

  for (const [treatment, gross] of grossByTreatment) {
    grossSoFar += gross;
    const nextAllocated = Math.round(totalCents * (grossSoFar / grossSubtotal));
    const amount = nextAllocated - allocated;
    allocated = nextAllocated;
    if (!amount) continue;
    if (treatment === 'exempt') {
      exempt += amount;
    } else if (treatment === 'untaxed') {
      untaxed += amount;
    } else {
      const id = wsfeVatIds.get(treatment);
      if (!id) throw new AppError('Hay un producto con una alícuota de IVA no soportada', 400);
      const base = Math.round(amount / (1 + treatment / 100));
      net += base;
      vat += amount - base;
      aliquots.push({ Id: id, BaseImp: base / 100, Importe: (amount - base) / 100 });
    }
  }

  return {
    ...common,
    ImpNeto: net / 100,
    ImpIVA: vat / 100,
    ImpOpEx: exempt / 100,
    ImpTotConc: untaxed / 100,
    Iva: aliquots.length ? aliquots : undefined,
  };
}

function buildInvoice(
  context: Connection,
  request: ArcaVoucher,
  cae: string,
  due: string,
  observations?: ArcaMessage[],
): FiscalInvoice {
  if (!/^\d{14}$/.test(cae) || !/^\d{8}$/.test(due)) {
    throw new AppError('ARCA devolvió una autorización incompleta. Se requiere conciliación.', 502);
  }
  return {
    provider: 'arca',
    issuerCuit: context.cuit,
    issuerName: context.issuerName ?? undefined,
    issuerGrossIncomeRegistration: context.issuer?.grossIncomeRegistration,
    issuerActivityStartDate: context.issuer?.activityStartDate,
    issuerVatLabel: [11, 13].includes(request.CbteTipo) ? 'RESPONSABLE MONOTRIBUTO' : 'IVA RESPONSABLE INSCRIPTO',
    vatAmount: request.ImpIVA,
    netAmount: request.ImpNeto,
    vatBreakdown: request.Iva?.flatMap(({ Id, BaseImp, Importe }) => {
      const rate = vatRateById.get(Id);
      return rate === undefined ? [] : [{ rate, netAmount: BaseImp, vatAmount: Importe }];
    }),
    fiscalDate: isoDate(request.CbteFch),
    ...([51, 53].includes(request.CbteTipo) ? { legend: 'OPERACIÓN SUJETA A RETENCIÓN' } : {}),
    pointOfSale: request.PtoVta,
    voucherType: request.CbteTipo,
    voucherNumber: request.CbteDesde,
    cae,
    caeDueDate: isoDate(due),
    documentType: request.DocTipo,
    documentNumber: request.DocNro,
    total: request.ImpTotal,
    currency: request.MonId,
    observations: observations?.map(({ Code, Msg }) => ({ code: Code, message: Msg })),
    pdfUrl: null,
  };
}

function sameAliquots(
  expected: NonNullable<ArcaVoucher['Iva']>,
  received: NonNullable<ArcaVoucher['Iva']>,
) {
  return expected.length === received.length && expected.every((row) => received.some((other) =>
    Number(other.Id) === row.Id && Number(other.BaseImp) === row.BaseImp && Number(other.Importe) === row.Importe,
  ));
}

function duplicateKey(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function pendingError(message = 'La serie fiscal tiene una emisión pendiente. Reintentá la operación original para consultar su CAE.') {
  return new AppError(message, 409);
}

async function arcaRequest<T>(request: () => Promise<T>, failureMessage: string) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AppError(failureMessage, 504)), ARCA_RESPONSE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([request(), timeout]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(failureMessage, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function latestNumber(context: Connection, voucherType: number, point = context.pointOfSale) {
  const last = await arcaRequest(
    () => context.authenticated(() => context.client.electronicBillingService.getLastVoucher(point, voucherType)),
    'Falló la consulta del último comprobante en ARCA',
  );
  if (last.errors?.err?.length || last.cbteNro == null ||
      !Number.isSafeInteger(Number(last.cbteNro)) || Number(last.cbteNro) < 0) {
    throw new AppError('ARCA no confirmó la numeración del punto y tipo de comprobante', 502);
  }
  return Number(last.cbteNro);
}

async function consultVoucher(context: Connection, reference: { number: number; point: number; type: number }) {
  // The high-level lookup in 2.0.2 discards Errors when ResultGet is missing.
  const raw = await arcaRequest(() => context.authenticated(() => context.client.genericService.call(
    ArcaServiceNames.WSFE, 'FECompConsultar', {
      FeCompConsReq: { CbteNro: reference.number, PtoVta: reference.point, CbteTipo: reference.type },
    },
  )), 'ARCA no respondió a la consulta del comprobante') as {
    FECompConsultarResult?: { ResultGet?: ConsultedVoucher; Errors?: { Err?: ArcaMessage[] } };
  };
  return raw.FECompConsultarResult;
}

async function recoverInvoice(context: Connection, attempt: { _id: Types.ObjectId; request: ArcaVoucher }) {
  const request = attempt.request;
  const response = await consultVoucher(context, {
    number: request.CbteDesde, point: request.PtoVta, type: request.CbteTipo,
  });
  const found = response?.ResultGet;
  if (!found) {
    const absent = response?.Errors?.Err?.some(({ Code }) => Number(Code) === 602);
    if (!absent || await latestNumber(context, request.CbteTipo, request.PtoVta) !== request.CbteDesde - 1) {
      throw pendingError('ARCA no confirmó el resultado de la emisión. La serie sigue pendiente de conciliación.');
    }

    if (context.environment === 'production' && process.env.ARCA_ALLOW_PRODUCTION_EMISSION !== 'true') {
      throw pendingError('La emisión en producción está deshabilitada. La consulta sigue disponible.');
    }
    const replay = await ArcaAttempt.updateOne({
      _id: attempt._id,
      state: 'pending',
      sentAt: { $lte: new Date(Date.now() - REPLAY_DELAY_MS) },
    }, { $set: { sentAt: new Date() } });
    if (!replay.modifiedCount) {
      throw pendingError('ARCA aún no informa el comprobante. Esperá dos minutos desde el envío y reintentá la operación original.');
    }

    // Replay the identical payload and number. Never allocate another number for an uncertain attempt.
    return submitStoredVoucher(context, attempt._id, request, true);
  }
  const fields = [
    'PtoVta', 'CbteTipo', 'CbteDesde', 'CbteHasta', 'CbteFch', 'DocTipo', 'DocNro', 'Concepto',
    'CondicionIVAReceptorId', 'ImpTotal', 'ImpNeto', 'ImpIVA', 'ImpTotConc', 'ImpOpEx', 'ImpTrib',
    'MonId', 'MonCotiz',
  ] as const;
  if (found.Resultado !== 'A' || found.EmisionTipo !== 'CAE' ||
      fields.some((field) => typeof request[field] === 'number'
        ? found[field] == null || Number(found[field]) !== request[field]
        : String(found[field]) !== String(request[field])) ||
      !sameAliquots(request.Iva ?? [], found.Iva?.AlicIva ?? []) ||
      (request.CbtesAsoc && !sameAssociatedInvoice(request.CbtesAsoc[0], found.CbtesAsoc?.CbteAsoc))) {
    throw pendingError('El comprobante hallado en ARCA difiere de la solicitud guardada. Conciliá la serie antes de volver a emitir.');
  }
  const invoice = buildInvoice(context, request, String(found.CodAutorizacion ?? ''), String(found.FchVto ?? ''), found.Observaciones?.Obs);
  await ArcaAttempt.updateOne({ _id: attempt._id, state: 'pending' }, { $set: { state: 'approved', invoice } });
  return invoice;
}

function sameAssociatedInvoice(
  expected: NonNullable<ArcaVoucher['CbtesAsoc']>[number],
  received: NonNullable<ArcaVoucher['CbtesAsoc']> | undefined,
) {
  return received?.length === 1 && received.some((row) =>
    Number(row.Tipo) === expected.Tipo && Number(row.PtoVta) === expected.PtoVta &&
    Number(row.Nro) === expected.Nro && (!row.Cuit || String(row.Cuit) === expected.Cuit) &&
    (!row.CbteFch || String(row.CbteFch) === expected.CbteFch),
  );
}

async function issueVoucher(
  context: Connection,
  operationKey: string,
  buildRequest: () => Omit<ArcaVoucher, 'CbteDesde' | 'CbteHasta'> | Promise<Omit<ArcaVoucher, 'CbteDesde' | 'CbteHasta'>>,
  beforeSubmit?: () => Promise<void>,
  replaceRecipient = false,
  creditNoteReason?: string,
): Promise<FiscalInvoice> {
  await ArcaAttempt.init();
  const seriesPrefix = `${context.environment}:${context.cuit}:`;
  const current = await ArcaAttempt.findOne({ operationKey, current: true });
  if (current) {
    if (replaceRecipient) {
      throw pendingError('Hay un envío fiscal sin conciliar. Usá Reintentar para consultar el comprobante original.');
    }
    if (!current.series.startsWith(seriesPrefix)) {
      throw pendingError('La venta tiene un intento registrado para otro ambiente o CUIT.');
    }
    if (current.invoice) return current.invoice;
    if (current.request) return recoverInvoice(context, { _id: current._id, request: current.request });
    if (Date.now() - current.createdAt.getTime() < REPLAY_DELAY_MS) throw pendingError();
    const expired = await ArcaAttempt.updateOne(
      { _id: current._id, state: 'pending', request: { $exists: false } },
      { $set: { state: 'rejected', current: false, rejection: 'El proceso se interrumpió antes de asignar numeración' } },
    );
    if (!expired.modifiedCount) throw pendingError();
  }

  if (context.environment === 'production') {
    if (process.env.ARCA_ALLOW_PRODUCTION_EMISSION !== 'true') {
      throw new AppError('La emisión de ARCA en producción todavía está deshabilitada', 503);
    }
    if (!context.issuerName) throw new AppError('Configurá la razón social en ARCA_ISSUER_NAME', 503);
    if (!context.issuer?.address?.trim() || !context.issuer.grossIncomeRegistration?.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(context.issuer.activityStartDate ?? '')) {
      throw new AppError('Completá domicilio, Ingresos Brutos e inicio de actividades del emisor', 503);
    }
  }

  const baseRequest = await buildRequest();
  const series = `${seriesPrefix}${context.pointOfSale}:${baseRequest.CbteTipo}`;
  const attempt = await ArcaAttempt.create({ operationKey, series, current: true, state: 'pending', creditNoteReason })
    .catch((error: unknown) => {
      if (duplicateKey(error)) throw pendingError();
      throw error;
    });

  let request: ArcaVoucher;
  try {
    const voucherNumber = (await latestNumber(context, baseRequest.CbteTipo)) + 1;
    request = { ...baseRequest, CbteDesde: voucherNumber, CbteHasta: voucherNumber };
    Voucher.create(request);
    await beforeSubmit?.();
  } catch (error) {
    await ArcaAttempt.updateOne({ _id: attempt._id, state: 'pending' }, {
      $set: { state: 'rejected', current: false, rejection: 'La emisión se detuvo antes del envío' },
    });
    throw error;
  }

  const reserved = await ArcaAttempt.updateOne(
    { _id: attempt._id, state: 'pending' },
    { $set: { request, sentAt: new Date() } },
  );
  if (!reserved.modifiedCount) throw pendingError();

  return submitStoredVoucher(context, attempt._id, request);
}

async function submitStoredVoucher(
  context: Connection,
  attemptId: Types.ObjectId,
  request: ArcaVoucher,
  replay = false,
): Promise<FiscalInvoice> {
  const result = await arcaRequest(
    () => context.client.electronicBillingService.createVoucher(request),
    'ARCA no confirmó el resultado de la emisión. Reintentá la operación para consultar el mismo comprobante.',
  );
  const voucherNumber = request.CbteDesde;
  const detail = result.response.FeDetResp?.FECAEDetResponse?.[0];
  const header = result.response.FeCabResp;
  if ((detail?.Resultado === 'R' || header?.Resultado === 'R') && !detail?.CAE && !result.cae) {
    const reason = [...(result.response.Errors?.Err ?? []), ...(detail?.Observaciones?.Obs ?? [])]
      .map(({ Code, Msg }) => {
        if ([10015, 10017].includes(Number(Code)) && [80, 86, 87].includes(request.DocTipo) &&
            /padr[oó]n/i.test(Msg ?? '')) {
          const environment = context.environment === 'homologation' ? ' de homologación' : '';
          return `${Code} ARCA rechazó el documento del receptor en el padrón${environment}. Revisá el tipo y número en los datos fiscales de la factura.`;
        }
        return [Code, Msg].filter(Boolean).join(' ');
      }).filter(Boolean).join(' · ');
    if (replay) throw pendingError('ARCA rechazó el reenvío de una emisión incierta. Se requiere conciliación.');
    await ArcaAttempt.updateOne({ _id: attemptId, state: 'pending' }, {
      $set: { state: 'rejected', current: false, rejection: reason || 'ARCA rechazó el comprobante' },
    });
    throw new AppError(reason || 'ARCA rechazó el comprobante', 422);
  }
  if (detail?.Resultado !== 'A' || Number(detail.CbteDesde) !== voucherNumber ||
      Number(detail.CbteHasta) !== voucherNumber || Number(header?.PtoVta) !== request.PtoVta ||
      Number(header?.CbteTipo) !== request.CbteTipo) {
    throw pendingError('ARCA devolvió una respuesta incompleta o inconsistente. Se requiere conciliación.');
  }

  const invoice = buildInvoice(context, request, String(result.cae), String(result.caeFchVto), detail.Observaciones?.Obs);
  await ArcaAttempt.updateOne({ _id: attemptId, state: 'pending' }, { $set: { state: 'approved', invoice } });
  return invoice;
}

function baseVoucher(
  context: Connection,
  business: IBusiness,
  createdAt: Date,
  amount: number,
  ticket?: SaleTicketPayload,
) {
  const total = roundAmount(amount);
  if (!Number.isFinite(total) || total <= 0) throw new AppError('El total debe ser mayor que cero para facturar', 400);
  const receiver = resolveReceiver(ticket?.customer);
  const type = resolveVoucherType(receiver);
  if (ticket?.invoiceLetter && (type === 11 || (ticket.invoiceLetter === 'B') !== (type === 6))) {
    throw new AppError(`No se puede emitir Factura ${ticket.invoiceLetter} con la condición fiscal configurada`, 400);
  }
  if (receiver.CondicionIVAReceptorId === 5 && receiver.DocNro === 0 && total >= CONSUMER_IDENTIFICATION_MINIMUM) {
    throw new AppError('Identificá al consumidor final para facturar por ese importe', 400);
  }
  return {
    CantReg: 1, PtoVta: context.pointOfSale, CbteTipo: type, Concepto: 1,
    ...receiver,
    CbteFch: formatFiscalDate(createdAt),
    ...voucherAmounts(total, type, ticket?.taxRate ?? business.taxRate, ticket?.items),
    MonId: 'PES', MonCotiz: 1,
  };
}

function issuanceConnection(business: IBusiness, salesOrigin: ArcaSalesOrigin): Connection {
  return { ...getArcaConnection(business), pointOfSale: getArcaSalesPoints()[salesOrigin], issuer: business };
}

async function creditNoteVoucher(context: Connection, saleId: string, invoice: CreditableInvoice) {
  const attempt = await ArcaAttempt.findOne({ operationKey: `sale:${saleId}`, state: 'approved' });
  if (attempt && !attempt.series.startsWith(`${context.environment}:${context.cuit}:`)) {
    throw new AppError('La factura se emitió en otro ambiente o con otro CUIT de ARCA', 409);
  }
  // Older invoices may have a CAE on the sale but no locally stored WSFE request.
  const consulted = attempt?.request ? undefined : (await consultVoucher(context, {
    number: invoice.voucherNumber, point: invoice.pointOfSale, type: invoice.voucherType,
  }))?.ResultGet;
  const original = attempt?.request ?? consulted;
  const cae = attempt?.request ? attempt.invoice?.cae : consulted?.CodAutorizacion;
  if (!original || String(cae) !== invoice.cae ||
      (consulted && (consulted.Resultado !== 'A' || consulted.EmisionTipo !== 'CAE')) ||
      Number(original.PtoVta) !== invoice.pointOfSale || Number(original.CbteTipo) !== invoice.voucherType ||
      Number(original.CbteDesde) !== invoice.voucherNumber || Number(original.CbteHasta) !== invoice.voucherNumber ||
      (invoice.documentType != null && Number(original.DocTipo) !== invoice.documentType) ||
      (invoice.documentNumber != null && Number(original.DocNro) !== invoice.documentNumber) ||
      Number(original.ImpTotal) !== invoice.total || !/^\d{8}$/.test(original.CbteFch) ||
      (invoice.fiscalDate && isoDate(original.CbteFch) !== invoice.fiscalDate)) {
    throw new AppError('No se pudo verificar la factura original en el ambiente de ARCA configurado', 409);
  }
  if (Number(original.Concepto) !== 1 || original.MonId !== 'PES' || Number(original.MonCotiz) !== 1) {
    throw new AppError('Esta emisión admite facturas de productos en pesos argentinos', 400);
  }
  const condition = Number(original.CondicionIVAReceptorId || (Number(original.DocTipo) === 99 ? 5 : 0));
  if (!condition) throw new AppError('ARCA no devolvió la condición de IVA del receptor de la factura', 409);
  return {
    CantReg: 1,
    PtoVta: context.pointOfSale,
    CbteTipo: creditNoteTypes.get(invoice.voucherType)!,
    Concepto: 1,
    DocTipo: Number(original.DocTipo),
    DocNro: Number(original.DocNro),
    CondicionIVAReceptorId: condition,
    CbteFch: formatFiscalDate(new Date()),
    ImpTotal: Number(original.ImpTotal),
    ImpTotConc: Number(original.ImpTotConc),
    ImpNeto: Number(original.ImpNeto),
    ImpOpEx: Number(original.ImpOpEx),
    ImpTrib: Number(original.ImpTrib),
    ImpIVA: Number(original.ImpIVA),
    Iva: attempt?.request?.Iva ?? consulted?.Iva?.AlicIva?.map(({ Id, BaseImp, Importe }) => ({
      Id: Number(Id), BaseImp: Number(BaseImp), Importe: Number(Importe),
    })),
    Tributos: attempt?.request?.Tributos ?? consulted?.Tributos?.Tributo?.map(({ Id, Desc, BaseImp, Alic, Importe }) => ({
      Id: Number(Id), Desc, BaseImp: Number(BaseImp), Alic: Number(Alic), Importe: Number(Importe),
    })),
    MonId: 'PES',
    MonCotiz: 1,
    CbtesAsoc: [{
      Tipo: invoice.voucherType, PtoVta: invoice.pointOfSale, Nro: invoice.voucherNumber,
      Cuit: String(context.cuit), CbteFch: String(original.CbteFch),
    }],
  };
}

export class AfipBillingService {
  async createFiscalInvoice(input: {
    business: IBusiness;
    saleId: string;
    salesOrigin: ArcaSalesOrigin;
    createdAt: Date;
    total: number;
    baseTicketPayload: SaleTicketPayload;
    beforeSubmit?: () => Promise<void>;
    replaceRecipient?: boolean;
  }) {
    const context = issuanceConnection(input.business, input.salesOrigin);
    const fiscalInvoice = await issueVoucher(
      context,
      `sale:${input.saleId}`,
      () => baseVoucher(context, input.business, input.createdAt, input.total, input.baseTicketPayload),
      input.beforeSubmit,
      input.replaceRecipient,
    );
    const condition = input.baseTicketPayload.customer?.conditionIvaReceptorId ?? 5;
    const recipientLegend = (fiscalInvoice.voucherType === 1 || fiscalInvoice.voucherType === 51) && [6, 13, 16].includes(condition)
      ? 'El crédito fiscal discriminado en el presente comprobante, solo podrá ser computado a efectos del Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley Nº 27.618.'
      : undefined;
    return {
      billingStatus: 'billed' as const,
      billingError: null,
      fiscalInvoice,
      ticketPayload: {
        ...input.baseTicketPayload,
        recipientIvaLabel: condition !== 5 ? FISCAL_IVA_LABELS[condition] : undefined,
        recipientLegend,
        businessCuil: String(fiscalInvoice.issuerCuit),
        createdAt: input.createdAt.toISOString(),
        billingStatus: 'billed' as const,
        billingError: null,
        fiscalInvoice,
      },
    };
  }

  async createCreditNote(business: IBusiness, saleId: string, invoice: CreditableInvoice, reason: string) {
    const context = { ...getArcaConnection(business), pointOfSale: invoice.pointOfSale, issuer: business };
    if (invoice.issuerCuit && invoice.issuerCuit !== context.cuit) {
      throw new AppError('La factura pertenece a otro CUIT emisor', 409);
    }
    return issueVoucher(context, creditNoteOperationKey(saleId), () =>
      creditNoteVoucher(context, saleId, invoice), undefined, false, reason,
    );
  }

  async diagnose(business: IBusiness) {
    const context = getArcaConnection(business);
    const pointsOfSale = getArcaSalesPoints();
    const ws = context.client.electronicBillingService;
    const status = await arcaRequest(() => ws.getServerStatus(), 'WSFEv1 no respondió al diagnóstico');
    const points = await arcaRequest(() => context.authenticated(() => ws.getSalesPoints()), 'Falló la autenticación o la consulta de puntos en ARCA');
    const errors = points.errors?.err ?? [];
    const unlistedInHomologation = context.environment === 'homologation' &&
      errors.length > 0 && errors.every(({ code }) => Number(code) === 602);
    if (errors.length && !unlistedInHomologation) {
      throw new AppError('ARCA rechazó la consulta autenticada del CUIT', 502);
    }
    const activePoints = (points.resultGet?.ptoVenta ?? []).filter((point) =>
      point.bloqueado !== 'S' && (!/^\d{8}$/.test(point.fechaBaja ?? '') ||
        point.fechaBaja === '00000000' || String(point.fechaBaja) > formatFiscalDate(new Date())),
    ).map(({ nro }) => Number(nro));
    for (const pointOfSale of Object.values(pointsOfSale)) {
      if (activePoints.includes(pointOfSale)) continue;
      if (!unlistedInHomologation) {
        throw new AppError(`El punto ${pointOfSale} no figura entre los puntos activos autorizados para este CUIT`, 502);
      }
      // Homologación puede admitir emisiones aunque el padrón de puntos esté vacío.
      await latestNumber({ ...context, pointOfSale }, resolveVoucherType(resolveReceiver()));
    }
    return {
      environment: context.environment,
      cuit: context.cuit,
      pointOfSale: pointsOfSale.pos,
      pointsOfSale,
      activePoints,
      certificateExpiresAt: context.certificateExpiresAt,
      status,
    };
  }

  async createTestFiscalTicket(business: IBusiness, reference: string) {
    if (getArcaEnvironment() !== 'homologation') {
      throw new AppError('La emisión de prueba solo está disponible en homologación', 403);
    }
    const context = issuanceConnection(business, 'pos');
    const fiscalInvoice = await issueVoucher(context, `test:${business._id}:${reference}`, () =>
      baseVoucher(context, business, new Date(), 100),
    );
    return { environment: context.environment, fiscalInvoice };
  }
}

export const afipBillingService = new AfipBillingService();
