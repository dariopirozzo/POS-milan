import QRCode from 'qrcode';
import { type FiscalInvoice } from './sales';

type BuildArcaQrInput = {
  businessCuil: string | null;
  createdAt: string;
  fiscalInvoice: FiscalInvoice | null;
};

function normalizeCuit(value: string | null) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return /^\d{11}$/.test(digits) ? Number(digits) : null;
}

export function buildArcaQrUrl(input: BuildArcaQrInput) {
  const fiscalInvoice = input.fiscalInvoice;
  const cuit = fiscalInvoice?.issuerCuit ?? normalizeCuit(input.businessCuil);

  if (!cuit || !fiscalInvoice) {
    return null;
  }

  const payload = {
    ver: 1,
    fecha: fiscalInvoice.fiscalDate ?? input.createdAt.slice(0, 10),
    cuit,
    ptoVta: fiscalInvoice.pointOfSale,
    tipoCmp: fiscalInvoice.voucherType,
    nroCmp: fiscalInvoice.voucherNumber,
    importe: Number(fiscalInvoice.total.toFixed(2)),
    moneda: fiscalInvoice.currency,
    ctz: 1,
    tipoDocRec: fiscalInvoice.documentType,
    nroDocRec: fiscalInvoice.documentNumber,
    tipoCodAut: 'E',
    codAut: Number(fiscalInvoice.cae),
  };

  return `https://www.arca.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')}`;
}

export async function buildArcaQrDataUrl(input: BuildArcaQrInput) {
  const qrUrl = buildArcaQrUrl(input);

  if (!qrUrl) {
    return null;
  }

  return QRCode.toDataURL(qrUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 148,
  });
}
