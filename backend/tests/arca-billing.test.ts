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
import { afipBillingService } from '../src/services/afip-billing.service';
import { buildArcaQrUrl } from '../src/utils/arca-qr';
import type { SaleTicketPayload } from '../src/utils/receipt';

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
    ARCA_POS_NUMBER: '1',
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

  const business = new Business({ name: 'Milan', address: 'Dirección de prueba', taxRate: 21, arcaCuil: '20-11111111-2' });
  const input = () => ({
    business,
    saleId: String(new Types.ObjectId()),
    createdAt: new Date('2026-11-22T01:45:00Z'),
    total: 121,
    baseTicketPayload: { customer: null } as SaleTicketPayload,
  });

  const cae = '74339745891201';
  let lastNumber = 0;
  let submitted: ArcaVoucher | undefined;
  let failAfterArca = false;
  let failBeforeArca = false;
  let reject = false;
  let found: ArcaVoucher | undefined;
  let releaseSubmission: (() => void) | undefined;
  let onSubmission: (() => void) | undefined;

  t.mock.method(ElectronicBillingService.prototype, 'getLastVoucher', async () => ({ cbteNro: lastNumber }));
  const emission = t.mock.method(ElectronicBillingService.prototype, 'createVoucher', async (request: ArcaVoucher) => {
    Voucher.create(request);
    submitted = request;
    if (onSubmission) {
      const blocked = new Promise<void>((resolve) => { releaseSubmission = resolve; });
      onSubmission();
      await blocked;
    }
    if (reject) {
      return { cae: '', caeFchVto: '', response: {
        FeCabResp: { Resultado: 'R' },
        FeDetResp: { FECAEDetResponse: [{ Resultado: 'R', Observaciones: { Obs: [{ Code: 1001, Msg: 'Rechazo simulado' }] } }] },
      } };
    }
    if (failBeforeArca) throw new Error('Connection lost before receipt');
    lastNumber = request.CbteDesde;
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
    if (!found || found.CbteDesde !== submitted?.CbteDesde) {
      return { FECompConsultarResult: { Errors: { Err: [{ Code: 602 }] } } };
    }
    return { FECompConsultarResult: { ResultGet: {
      ...found, Resultado: 'A', CodAutorizacion: cae, FchVto: '20261201', EmisionTipo: 'CAE',
      Iva: { AlicIva: found.Iva },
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
});
