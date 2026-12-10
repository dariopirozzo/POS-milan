import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import { ElectronicBillingService, GenericService, Voucher } from '@arcasdk/core';
import { ArcaAttempt, type ArcaVoucher } from '../src/models/ArcaAttempt';
import { Business } from '../src/models/Business';
import { CashRegisterSession } from '../src/models/CashRegisterSession';
import { Customer } from '../src/models/Customer';
import { Product } from '../src/models/Product';
import { Sale } from '../src/models/Sale';
import { afipBillingService } from '../src/services/afip-billing.service';
import { salesHistoryService } from '../src/services/sales-history.service';
import { salesService } from '../src/services/sales.service';
import { buildArcaQrUrl } from '../src/utils/arca-qr';
import { buildSaleTicketHtml, type SaleTicketPayload } from '../src/utils/receipt';

test('emisión y conciliación con WSFE simulado y MongoDB real', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'milan-arca-'));
  const database = `milan-arca-test-${randomUUID()}`;
  t.after(async () => {
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    rmSync(directory, { recursive: true, force: true });
  });

  const key = join(directory, 'key.pem');
  const certificate = join(directory, 'cert.pem');
  execFileSync('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-x509', '-days', '1',
    '-subj', '/CN=ARCA simulated test', '-keyout', key, '-out', certificate], { stdio: 'ignore' });
  Object.assign(process.env, {
    ARCA_ENVIRONMENT: 'homologation',
    ARCA_CERT_PATH: certificate,
    ARCA_KEY_PATH: key,
    ARCA_CUIT: '20111111112',
    ARCA_POS_NUMBER: '7',
    ARCA_CUSTOMERS_POS_NUMBER: '12',
    ARCA_ISSUER_VAT: 'ri',
    ARCA_ISSUER_NAME: 'Emisor simulado',
    ARCA_ALLOW_PRODUCTION_EMISSION: 'false',
  });
  delete process.env.ARCA_CERT;
  delete process.env.ARCA_KEY;
  await mongoose.connect(process.env.ARCA_TEST_MONGO_URI || 'mongodb://127.0.0.1:27028/?replicaSet=milanLocal', {
    dbName: database,
    serverSelectionTimeoutMS: 3000,
  });

  const business = new Business({
    name: 'Milan',
    address: 'Dirección de prueba',
    taxRate: 21,
    arcaCuil: '20-11111111-2',
    grossIncomeRegistration: '20-11111111-2',
    activityStartDate: '2022-11-01',
  });
  const input = () => ({
    business,
    saleId: String(new Types.ObjectId()),
    salesOrigin: 'pos' as const,
    createdAt: new Date('2026-11-22T01:45:00Z'),
    total: 121,
    baseTicketPayload: { customer: null } as SaleTicketPayload,
  });

  const cae = '74339745891201';
  const lastNumbers = new Map<string, number>();
  let submitted: ArcaVoucher | undefined;
  let failAfterArca = false;
  let failBeforeArca = false;
  let reject = false;
  let rejectRecipient = false;
  let found: ArcaVoucher | undefined;
  let wrongAssociatedInvoice = false;
  let releaseSubmission: (() => void) | undefined;
  let onSubmission: (() => void) | undefined;

  t.mock.method(ElectronicBillingService.prototype, 'getLastVoucher', async (point: number, type: number) => ({
    cbteNro: lastNumbers.get(`${point}:${type}`) ?? 0,
  }));
  const emission = t.mock.method(ElectronicBillingService.prototype, 'createVoucher', async (request: ArcaVoucher) => {
    Voucher.create(request);
    submitted = request;
    if (onSubmission) {
      const blocked = new Promise<void>((resolve) => { releaseSubmission = resolve; });
      onSubmission();
      await blocked;
    }
    if (reject || rejectRecipient) {
      const observation = rejectRecipient
        ? { Code: 10015, Msg: 'El documento no se encuentra registrado en los padrones' }
        : { Code: 1001, Msg: 'Rechazo simulado' };
      return { cae: '', caeFchVto: '', response: {
        FeCabResp: { Resultado: 'R' },
        FeDetResp: { FECAEDetResponse: [{ Resultado: 'R', Observaciones: { Obs: [observation] } }] },
      } };
    }
    if (failBeforeArca) throw new Error('Connection lost before receipt');
    lastNumbers.set(`${request.PtoVta}:${request.CbteTipo}`, request.CbteDesde);
    found = request;
    if (failAfterArca) throw new Error('Connection lost after approval');
    return { cae, caeFchVto: '20261201', response: {
      FeCabResp: { PtoVta: request.PtoVta, CbteTipo: request.CbteTipo, Resultado: 'A' },
      FeDetResp: { FECAEDetResponse: [{ Resultado: 'A', CbteDesde: request.CbteDesde, CbteHasta: request.CbteHasta }] },
    } };
  });

  t.mock.method(GenericService.prototype, 'call', async (_service, method, params) => {
    assert.equal(method, 'FECompConsultar');
    assert.equal(params.FeCompConsReq.CbteNro, submitted?.CbteDesde);
    if (!found || found.CbteDesde !== params.FeCompConsReq.CbteNro ||
        found.CbteTipo !== params.FeCompConsReq.CbteTipo || found.PtoVta !== params.FeCompConsReq.PtoVta) {
      return { FECompConsultarResult: { Errors: { Err: [{ Code: 602 }] } } };
    }
    return { FECompConsultarResult: { ResultGet: {
      ...found, Resultado: 'A', CodAutorizacion: cae, FchVto: '20261201', EmisionTipo: 'CAE',
      Iva: { AlicIva: found.Iva },
      CbtesAsoc: { CbteAsoc: wrongAssociatedInvoice
        ? found.CbtesAsoc?.map((row) => ({ ...row, Nro: row.Nro + 1 }))
        : found.CbtesAsoc },
    } } };
  });

  await t.test('factura B con IVA, fecha de Argentina y serie desde cero', async () => {
    const sale = input();
    const result = await afipBillingService.createFiscalInvoice(sale);
    assert.equal(result.fiscalInvoice.voucherType, 6);
    assert.equal(result.fiscalInvoice.voucherNumber, 1);
    assert.equal(result.fiscalInvoice.netAmount, 100);
    assert.equal(result.fiscalInvoice.vatAmount, 21);
    assert.equal(result.fiscalInvoice.fiscalDate, '2026-11-21');
    assert.equal(submitted?.CondicionIVAReceptorId, 5);
    assert.equal(submitted?.CbteFch, '20261121');
    assert.equal(result.ticketPayload.businessCuil, '20111111112');
    const qr = buildArcaQrUrl({ fiscalInvoice: result.fiscalInvoice, businessCuil: null, createdAt: '2026-11-22' });
    assert.ok(qr);
    const encoded = new URL(qr).searchParams.get('p');
    assert.ok(encoded);
    assert.equal(JSON.parse(Buffer.from(encoded, 'base64').toString()).fecha, '2026-11-21');
    await afipBillingService.createFiscalInvoice(sale);
    assert.equal(emission.mock.callCount(), 1);
  });

  await t.test('misma serie rechaza una segunda emisión en paralelo y recupera un CAE ya autorizado', async () => {
    const sale = input();
    failAfterArca = true;
    const entered = new Promise<void>((resolve) => { onSubmission = resolve; });
    const ongoing = afipBillingService.createFiscalInvoice(sale);
    const failure = assert.rejects(ongoing, /no confirmó el resultado/);
    await entered;
    await assert.rejects(afipBillingService.createFiscalInvoice(input()), /emisión pendiente/);
    releaseSubmission?.();
    await failure;
    onSubmission = undefined;
    failAfterArca = false;
    const recovered = await afipBillingService.createFiscalInvoice(sale);
    assert.equal(recovered.fiscalInvoice.voucherNumber, 2);
    assert.equal(recovered.fiscalInvoice.cae, cae);
    assert.equal(emission.mock.callCount(), 2);
  });

  await t.test('602 reenvía solamente la solicitud original con el mismo número', async () => {
    const sale = input();
    failBeforeArca = true;
    await assert.rejects(afipBillingService.createFiscalInvoice(sale), /no confirmó el resultado/);
    const original = submitted;
    failBeforeArca = false;
    await assert.rejects(afipBillingService.createFiscalInvoice(sale), /Esperá dos minutos/);
    await ArcaAttempt.updateOne({ operationKey: `sale:${sale.saleId}` }, { $set: { sentAt: new Date(0) } });
    const result = await afipBillingService.createFiscalInvoice({ ...sale, total: 300 });
    assert.deepEqual(submitted, original);
    assert.equal(result.fiscalInvoice.total, 121);
    assert.equal(result.fiscalInvoice.voucherNumber, 3);
  });

  await t.test('un rechazo explícito libera la serie y conserva su diagnóstico', async () => {
    reject = true;
    const sale = input();
    await assert.rejects(afipBillingService.createFiscalInvoice(sale), /1001 Rechazo simulado/);
    assert.ok(await ArcaAttempt.exists({ operationKey: `sale:${sale.saleId}`, state: 'rejected' }));
    reject = false;
    assert.equal((await afipBillingService.createFiscalInvoice(sale)).fiscalInvoice.voucherNumber, 4);
  });

  await t.test('Factura A con descuento, 21%, exento y no gravado', async () => {
    process.env.ARCA_INVOICE_A_TYPE = '1';
    const sale = input();
    sale.total = 153.45;
    sale.baseTicketPayload.customer = {
      id: 'cliente', name: 'Receptor', documentType: 80,
      documentNumber: '20-11111111-2', conditionIvaReceptorId: 1,
    };
    sale.baseTicketPayload.items = [
      { productId: '1', description: 'Gravado', quantity: 1, unitPrice: 121, lineTotal: 121, vatTreatment: 21 },
      { productId: '2', description: 'Exento', quantity: 1, unitPrice: 30, lineTotal: 30, vatTreatment: 'exempt' },
      { productId: '3', description: 'No gravado', quantity: 1, unitPrice: 19.5, lineTotal: 19.5, vatTreatment: 'untaxed' },
    ];
    const result = await afipBillingService.createFiscalInvoice(sale);
    assert.equal(result.fiscalInvoice.voucherType, 1);
    assert.deepEqual(result.fiscalInvoice.vatBreakdown, [{ rate: 21, netAmount: 90, vatAmount: 18.9 }]);
    assert.equal(submitted?.ImpNeto, 90);
    assert.equal(submitted?.ImpIVA, 18.9);
    assert.equal(submitted?.ImpOpEx, 27);
    assert.equal(submitted?.ImpTotConc, 17.55);
    assert.equal(submitted?.ImpTotal, 153.45);
  });

  await t.test('producción bloquea la prueba y la emisión regular por defecto', async () => {
    process.env.ARCA_ENVIRONMENT = 'production';
    try {
      await assert.rejects(afipBillingService.createTestFiscalTicket(business, randomUUID()), /solo está disponible en homologación/);
      await assert.rejects(afipBillingService.createFiscalInvoice(input()), /producción todavía está deshabilitada/);
    } finally {
      process.env.ARCA_ENVIRONMENT = 'homologation';
    }
  });

  await t.test('producción habilitada exige completar los datos fiscales antes de enviar', async () => {
    const sale = input();
    sale.business = new Business({ name: business.name, address: business.address, arcaCuil: business.arcaCuil });
    const previousEmissions = emission.mock.callCount();
    Object.assign(process.env, { ARCA_ENVIRONMENT: 'production', ARCA_ALLOW_PRODUCTION_EMISSION: 'true' });
    try {
      await assert.rejects(afipBillingService.createFiscalInvoice(sale), /Ingresos Brutos e inicio de actividades/);
      assert.equal(emission.mock.callCount(), previousEmissions);
    } finally {
      Object.assign(process.env, { ARCA_ENVIRONMENT: 'homologation', ARCA_ALLOW_PRODUCTION_EMISSION: 'false' });
    }
  });

  await t.test('el POS emite según el medio de pago y conserva los reintentos sin duplicar ventas', async () => {
    await business.save();
    const product = await Product.create({
      businessId: business._id, name: 'Producto de prueba', cost: 80, price: 121,
      profitPercentage: 51, stock: 10, minimumStock: 0, vatTreatment: 21,
    });
    const businessId = String(business._id);
    const userId = String(new Types.ObjectId());
    const items = [{ productId: String(product._id), quantity: 1, price: 121 }];
    const initialEmissions = emission.mock.callCount();

    const { sale: cash } = await salesService.createSale(businessId, userId, {
      items, paymentMethod: 'cash', invoiceType: 'fiscal_ticket',
    });
    assert.equal(cash.invoiceType, 'consumer_final');
    assert.equal(cash.billingStatus, 'not_applicable');
    assert.equal(cash.fiscalInvoice, null);
    assert.equal(emission.mock.callCount(), initialEmissions);

    const { sale: internalTransfer } = await salesService.createSale(businessId, userId, {
      items, paymentMethod: 'transfer', invoiceType: 'consumer_final',
    });
    assert.equal(internalTransfer.invoiceType, 'consumer_final');
    assert.equal(internalTransfer.billingStatus, 'not_applicable');
    assert.equal(internalTransfer.fiscalInvoice, null);
    assert.equal(emission.mock.callCount(), initialEmissions);

    for (const paymentMethod of ['transfer', 'credit_card', 'debit_card', 'mixed']) {
      const { sale } = await salesService.createSale(businessId, userId, {
        items,
        paymentMethod,
        invoiceType: paymentMethod === 'transfer' ? 'fiscal_ticket' : 'consumer_final',
        paymentBreakdown: paymentMethod === 'mixed'
          ? [{ method: 'cash', amount: 21 }, { method: 'transfer', amount: 100 }]
          : undefined,
      });
      assert.equal(sale.invoiceType, 'fiscal_ticket', paymentMethod);
      assert.equal(sale.billingStatus, 'billed', sale.billingError ?? paymentMethod);
      assert.equal(sale.fiscalInvoice?.total, 121, paymentMethod);
      assert.equal(sale.fiscalInvoice?.issuerGrossIncomeRegistration, business.grossIncomeRegistration);
      assert.equal(sale.fiscalInvoice?.issuerActivityStartDate, business.activityStartDate);
      const html = buildSaleTicketHtml(sale.ticketPayload as SaleTicketPayload);
      assert.match(html, /DIRECCIÓN DE PRUEBA/);
      assert.match(html, /IIBB: 20-11111111-2/);
      assert.match(html, /INICIO DE ACTIVIDADES: 01\/11\/2022/);
    }
    assert.equal(emission.mock.callCount(), initialEmissions + 4);

    const customer = await Customer.create({ businessId, name: 'Cliente de prueba' });
    const { sale: customerSale } = await salesService.createSale(businessId, userId, {
      items, customerId: String(customer._id), paymentMethod: 'cash', invoiceType: 'fiscal_ticket',
    });
    assert.equal(customerSale.billingStatus, 'not_applicable');
    assert.equal(emission.mock.callCount(), initialEmissions + 4);

    const input = { items, paymentMethod: 'transfer', clientReference: randomUUID() };
    reject = true;
    try {
      const { sale } = await salesService.createSale(businessId, userId, input);
      assert.equal(sale.status, 'completed');
      assert.equal(sale.billingStatus, 'pending');
      assert.match(sale.billingError ?? '', /1001 Rechazo simulado/);
      const { sale: duplicate } = await salesService.createSale(businessId, userId, input);
      assert.equal(duplicate.id, sale.id);
      assert.equal(emission.mock.callCount(), initialEmissions + 5);
      reject = false;
      const retried = await salesService.retrySaleBilling(businessId, sale.id);
      assert.equal(retried.billingStatus, 'billed');
      assert.equal(emission.mock.callCount(), initialEmissions + 6);
      assert.equal((await Product.findById(product._id))?.stock, 2);
    } finally {
      reject = false;
    }
  });

  await t.test('nota de crédito total asociada a la factura, conciliada y guardada una sola vez', async () => {
    const businessId = String(business._id);
    const userId = String(new Types.ObjectId());
    const product = await Product.create({
      businessId, name: 'Producto para acreditar', cost: 80, price: 121,
      profitPercentage: 51, stock: 10, minimumStock: 0, vatTreatment: 21,
    });
    const items = [{ productId: String(product._id), quantity: 1 }];
    const { sale: internal } = await salesService.createSale(businessId, userId, { items, paymentMethod: 'cash' });
    await assert.rejects(salesService.issueCreditNote(businessId, internal.id, 'Devolución'), /factura autorizada/);
    const { sale } = await salesService.createSale(businessId, userId, { items, paymentMethod: 'transfer' });
    assert.ok(sale.fiscalInvoice);
    const invoiceRequest = submitted;
    assert.ok(invoiceRequest);
    await assert.rejects(salesService.issueCreditNote(String(new Types.ObjectId()), sale.id, 'Devolución'), /Venta no encontrada/);

    const emissionCount = emission.mock.callCount();
    failAfterArca = true;
    try {
      await assert.rejects(salesService.issueCreditNote(businessId, sale.id, 'Devolución'), /no confirmó el resultado/);
    } finally {
      failAfterArca = false;
    }
    const creditRequest = submitted;
    assert.ok(creditRequest);
    assert.equal(creditRequest.CbteTipo, 8);
    assert.equal(creditRequest.CbteDesde, 1);
    assert.equal(creditRequest.PtoVta, invoiceRequest.PtoVta);
    assert.deepEqual(creditRequest.CbtesAsoc, [{
      Tipo: 6, PtoVta: invoiceRequest.PtoVta, Nro: invoiceRequest.CbteDesde,
      Cuit: String(sale.fiscalInvoice.issuerCuit), CbteFch: invoiceRequest.CbteFch,
    }]);
    assert.deepEqual(creditRequest.Iva, invoiceRequest.Iva);
    assert.equal(creditRequest.ImpTotal, invoiceRequest.ImpTotal);
    assert.equal(creditRequest.CondicionIVAReceptorId, invoiceRequest.CondicionIVAReceptorId);
    const pending = await salesService.getSaleDetail(businessId, sale.id);
    assert.equal(pending.creditNotePending, true);
    assert.equal(pending.creditNoteReason, 'Devolución');
    assert.equal(pending.creditNote, null);

    wrongAssociatedInvoice = true;
    try {
      await assert.rejects(salesService.issueCreditNote(businessId, sale.id, 'Otro motivo'), /difiere/);
    } finally {
      wrongAssociatedInvoice = false;
    }
    const recovered = await salesService.issueCreditNote(businessId, sale.id, 'Otro motivo');
    assert.equal(recovered.creditNote?.cae, cae);
    assert.equal(recovered.creditNote?.reason, 'Devolución');
    assert.equal(recovered.creditNotePending, false);
    const reopened = await salesService.getSaleDetail(businessId, sale.id);
    assert.deepEqual(reopened.creditNote, recovered.creditNote);
    const repeated = await salesService.issueCreditNote(businessId, sale.id.toUpperCase(), 'Otro motivo');
    assert.deepEqual(repeated.creditNote, recovered.creditNote);
    assert.deepEqual(repeated.fiscalInvoice, sale.fiscalInvoice);
    assert.equal(emission.mock.callCount(), emissionCount + 1);
  });

  await t.test('nota de crédito C toma los datos de ARCA si falta el intento original', async () => {
    process.env.ARCA_ISSUER_VAT = 'monotributo';
    try {
      const sale = input();
      const { fiscalInvoice } = await afipBillingService.createFiscalInvoice(sale);
      assert.equal(fiscalInvoice.voucherType, 11);
      await ArcaAttempt.deleteOne({ operationKey: `sale:${sale.saleId}` });
      const note = await afipBillingService.createCreditNote(business, sale.saleId, fiscalInvoice, 'Devolución');
      assert.equal(note.voucherType, 13);
      assert.equal(note.issuerVatLabel, 'RESPONSABLE MONOTRIBUTO');
      assert.equal(note.netAmount, 121);
      assert.equal(note.vatAmount, 0);
      assert.equal(submitted?.Iva, undefined);
      assert.equal(submitted?.CbtesAsoc?.[0]?.Tipo, 11);
    } finally {
      process.env.ARCA_ISSUER_VAT = 'ri';
    }
  });

  await t.test('Factura B histórica 0007-00032723 queda habilitada con su CAE y conserva el receptor devuelto por ARCA', async () => {
    const businessId = String(business._id);
    const sales = Sale.db.db!.collection('sales');
    const imported = {
      businessId: business._id, source: 'dsi', IdMovimiento: 411302, IdEntidad: 0,
      Tipo: 'F', CodigoAFIP: '006', Numero: '000700032723', Fecha: '2026-12-04',
      Signo: 1, ImpTotal: 5511, CAE: cae,
    };
    await sales.insertMany([
      imported,
      { ...imported, IdMovimiento: 139050, CodigoAFIP: '000', CAE: null },
      { ...imported, IdMovimiento: 411303, imputaciones: [{ Tipo: 'C', IdImputacion: 411304, Importe: 100 }] },
      { ...imported, IdMovimiento: 411304, Tipo: 'C', CodigoAFIP: '008', Signo: -1 },
    ]);
    const original: ArcaVoucher = {
      CantReg: 1, PtoVta: 7, CbteTipo: 6, CbteDesde: 32723, CbteHasta: 32723, CbteFch: '20261204',
      Concepto: 1, DocTipo: 96, DocNro: 12345678, CondicionIVAReceptorId: 5, MonId: 'PES', MonCotiz: 1,
      ImpTotal: 5511, ImpNeto: 4554.55, ImpIVA: 956.45, ImpOpEx: 0, ImpTotConc: 0, ImpTrib: 0,
      Iva: [{ Id: 5, BaseImp: 4554.55, Importe: 956.45 }],
    };
    submitted = found = original;
    const detail = await salesHistoryService.getLegacy(businessId, imported.IdMovimiento);
    assert.equal(detail.canIssueCreditNote, true);
    assert.equal(detail.fiscalReference?.pointOfSale, 7);
    assert.equal(detail.fiscalReference?.voucherNumber, 32723);
    assert.equal((await salesHistoryService.getLegacy(businessId, 139050)).canIssueCreditNote, false);
    assert.equal((await salesHistoryService.getLegacy(businessId, 411303)).linkedCredit, true);
    await assert.rejects(salesHistoryService.issueLegacyCreditNote(businessId, 411303, 'Devolución'), /ya tiene una nota/);
    await assert.rejects(salesHistoryService.issueLegacyCreditNote(String(new Types.ObjectId()), imported.IdMovimiento, 'Devolución'), /no encontrado/);
    const before = emission.mock.callCount();
    const credited = await salesHistoryService.issueLegacyCreditNote(businessId, imported.IdMovimiento, 'Devolución');
    assert.equal(credited.creditNote?.voucherType, 8);
    assert.equal(credited.creditNote?.documentType, 96);
    assert.equal(credited.creditNote?.documentNumber, 12345678);
    assert.equal(credited.creditNote?.total, 5511);
    assert.deepEqual(submitted.CbtesAsoc?.[0], { Tipo: 6, PtoVta: 7, Nro: 32723, Cuit: '20111111112', CbteFch: '20261204' });
    assert.deepEqual((await salesHistoryService.getLegacy(businessId, imported.IdMovimiento)).creditNote, credited.creditNote);
    assert.deepEqual((await salesHistoryService.issueLegacyCreditNote(businessId, imported.IdMovimiento, 'Otro motivo')).creditNote, credited.creditNote);
    assert.equal(emission.mock.callCount(), before + 1);
  });

  await t.test('permite corregir el receptor de la misma venta después de un rechazo del padrón', async () => {
    const businessId = String(business._id);
    const userId = String(new Types.ObjectId());
    const product = await Product.create({
      businessId, name: 'Producto para corregir receptor', cost: 80, price: 121,
      profitPercentage: 51, stock: 10, minimumStock: 0, vatTreatment: 21,
    });
    const items = [{ productId: String(product._id), quantity: 1 }];
    const customer = await Customer.create({
      businessId, name: 'Consumidor final', documentType: 80, documentNumber: '30123456781', conditionIvaReceptorId: 5,
    });
    rejectRecipient = true;
    const { sale } = await salesService.createSale(businessId, userId, {
      items, customerId: String(customer._id), paymentMethod: 'transfer',
      invoiceLetter: 'B',
      fiscalRecipient: { documentType: 80, documentNumber: '30123456781', conditionIvaReceptorId: 5 },
    }).finally(() => { rejectRecipient = false; });
    assert.match(sale.billingError ?? '', /10015.*padrón de homologación/);
    assert.equal(sale.status, 'pending_billing');
    assert.equal(submitted?.DocTipo, 80);
    assert.equal((await Product.findById(product._id))?.stock, 10);

    const resolved = await salesService.issueFiscalTicket(businessId, sale.id, { invoiceLetter: 'B', fiscalRecipient: null });
    assert.equal(resolved.id, sale.id);
    assert.equal(resolved.status, 'completed', resolved.billingError ?? undefined);
    assert.equal(resolved.fiscalInvoice?.documentType, 99);
    assert.equal(resolved.fiscalInvoice?.documentNumber, 0);
    assert.equal(resolved.fiscalInvoice?.pointOfSale, 12);
    assert.equal((await Customer.findById(customer._id))?.documentNumber, '30123456781');
    assert.equal((await Product.findById(product._id))?.stock, 9);
    await assert.rejects(salesService.issueFiscalTicket(businessId, sale.id, { invoiceLetter: 'B' }), /ya está facturada/);

    const { sale: internalTicket } = await salesService.createSale(businessId, userId, {
      items, customerId: String(customer._id), paymentMethod: 'cash',
    });
    const issued = await salesService.issueFiscalTicket(businessId, internalTicket.id);
    assert.equal(issued.fiscalInvoice?.documentType, 99);
    assert.equal(issued.fiscalInvoice?.documentNumber, 0);
  });

  await t.test('Factura A en POS y Clientes, guardado de datos y reintento con el receptor original', async () => {
    const businessId = String(business._id);
    const userId = String(new Types.ObjectId());
    const product = await Product.create({
      businessId, name: 'Producto para facturación', cost: 80, price: 121,
      profitPercentage: 51, stock: 10, minimumStock: 0, vatTreatment: 21,
    });
    const items = [{ productId: String(product._id), quantity: 1, price: 121 }];
    const customer = await Customer.create({ businessId, name: 'Cliente con ficha incompleta' });
    const customerId = String(customer._id);
    const customerCount = await Customer.countDocuments({ businessId });
    const fiscalRecipient = {
      name: 'Receptor de prueba S.A.',
      address: 'Domicilio fiscal 123',
      documentType: 80,
      documentNumber: '30-12345678-1',
      conditionIvaReceptorId: 6,
    };

    await assert.rejects(salesService.createSale(businessId, userId, {
      items, paymentMethod: 'transfer', invoiceLetter: 'A',
      fiscalRecipient: { ...fiscalRecipient, documentNumber: '30-12345678-2' },
    }), /CUIT válido/);
    await assert.rejects(salesService.createSale(businessId, userId, {
      items: [{ ...items[0], price: 10_000_000 }], paymentMethod: 'transfer', invoiceLetter: 'B',
    }), /Identificá al consumidor final/);
    assert.equal((await Product.findById(product._id))?.stock, 10);

    const { sale: pos } = await salesService.createSale(businessId, userId, {
      items, paymentMethod: 'transfer', invoiceLetter: 'A', fiscalRecipient,
    });
    assert.equal(pos.billingStatus, 'billed', pos.billingError ?? undefined);
    assert.equal(pos.fiscalInvoice?.voucherType, 1);
    assert.equal(pos.fiscalInvoice?.pointOfSale, 7);
    assert.equal(pos.fiscalInvoice?.documentNumber, 30123456781);
    assert.equal(pos.customer, null);
    assert.equal(await Customer.countDocuments({ businessId }), customerCount);
    const posTicket = pos.ticketPayload as Partial<SaleTicketPayload>;
    assert.equal(posTicket.customer?.address, fiscalRecipient.address);
    assert.equal(posTicket.recipientIvaLabel, 'Responsable Monotributo');
    assert.match(posTicket.recipientLegend ?? '', /27\.618/);

    reject = true;
    try {
      const { sale } = await salesService.createSale(businessId, userId, {
        items, customerId, paymentMethod: 'debit_card', invoiceLetter: 'A', fiscalRecipient,
      });
      assert.equal(sale.status, 'pending_billing');
      assert.equal(sale.billingStatus, 'pending');
      assert.equal(submitted?.PtoVta, 12);
      assert.equal((await Product.findById(product._id))?.stock, 9);
      const saved = await Customer.findById(customerId);
      assert.equal(saved?.name, fiscalRecipient.name);
      assert.equal(saved?.address, fiscalRecipient.address);
      assert.equal(saved?.documentNumber, '30123456781');
      assert.equal(saved?.conditionIvaReceptorId, 6);
      await Customer.updateOne({ _id: customerId }, { $set: { address: 'Domicilio fiscal nuevo' } });

      reject = false;
      const retried = await salesService.retrySaleBilling(businessId, sale.id);
      assert.equal(retried.status, 'completed', retried.billingError ?? undefined);
      assert.equal(retried.fiscalInvoice?.voucherType, 1);
      assert.equal(retried.fiscalInvoice?.pointOfSale, 12);
      assert.equal(retried.fiscalInvoice?.voucherNumber, 1);
      assert.equal((retried.ticketPayload as Partial<SaleTicketPayload>).customer?.address, fiscalRecipient.address);
    } finally {
      reject = false;
    }

    const { sale: reuse } = await salesService.createSale(businessId, userId, {
      items, customerId, paymentMethod: 'transfer',
    });
    assert.equal(reuse.fiscalInvoice?.voucherType, 1, reuse.billingError ?? undefined);
    assert.equal(reuse.fiscalInvoice?.pointOfSale, 12);
    assert.equal(reuse.fiscalInvoice?.voucherNumber, 2);
    assert.equal((reuse.ticketPayload as Partial<SaleTicketPayload>).customer?.address, 'Domicilio fiscal nuevo');

    const { sale: zeroAdvance } = await salesService.createSale(businessId, userId, {
      items, customerId, paymentMethod: 'transfer', initialPayment: 0,
    });
    assert.equal(zeroAdvance.billingStatus, 'not_applicable');
    assert.equal(zeroAdvance.initialPayment, 0);

    const consumer = await Customer.create({ businessId, name: 'Consumidor identificado', documentType: 96, documentNumber: '30123456' });
    const { sale: invoiceB } = await salesService.createSale(businessId, userId, {
      items, customerId: String(consumer._id), paymentMethod: 'credit_card',
    });
    assert.equal(invoiceB.fiscalInvoice?.voucherType, 6, invoiceB.billingError ?? undefined);
    assert.equal(invoiceB.fiscalInvoice?.documentType, 99);
    assert.equal(invoiceB.fiscalInvoice?.documentNumber, 0);
    assert.equal(invoiceB.customer?.documentNumber, '30123456');

    const { sale: identifiedB } = await salesService.createSale(businessId, userId, {
      items: [{ ...items[0], price: 10_000_000 }],
      customerId: String(consumer._id), paymentMethod: 'credit_card',
    });
    assert.equal(identifiedB.fiscalInvoice?.documentType, 96, identifiedB.billingError ?? undefined);
    assert.equal(identifiedB.fiscalInvoice?.documentNumber, 30123456);

    const cashRegister = await CashRegisterSession.create({ businessId, openedByUserId: userId });
    const { sale: cashAdvance } = await salesService.createSale(businessId, userId, {
      items, customerId, paymentMethod: 'cash', initialPayment: 50,
    });
    assert.equal(cashAdvance.billingStatus, 'not_applicable');
    const { sale: transferAdvance } = await salesService.createSale(businessId, userId, {
      items, customerId, paymentMethod: 'transfer', initialPayment: 30,
    });
    assert.equal(transferAdvance.fiscalInvoice?.total, 121, transferAdvance.billingError ?? undefined);
    const closing = await CashRegisterSession.findById(cashRegister._id);
    assert.equal(closing?.expectedCash, 50);
    assert.equal(closing?.paymentTotals.transfer, 30);
  });
});
