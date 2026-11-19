import Afip = require('@afipsdk/afip.js');
import { readFileSync } from 'fs';
import { type IBusiness } from '../models/Business';
import { AppError } from '../utils/appError';
import { decryptString } from '../utils/crypto';
import {
  buildAfipTestTicketHtml,
  buildSaleTicketHtml,
  buildSaleTicketHtmlWithOptions,
  type SaleTicketPayload,
} from '../utils/receipt';
import { buildArcaQrDataUrl, buildArcaQrUrl } from '../utils/arca-qr';
import { roundAmount, type FiscalInvoice } from '../utils/sales';

const DEFAULT_DEVELOPMENT_CUIT = 20409378472;
const DEFAULT_POINT_OF_SALE = 1;
const FACTURA_A_VOUCHER_TYPE = 1;
const FACTURA_C_VOUCHER_TYPE = 11;
const CONSUMIDOR_FINAL_DOC_TYPE = 99;
const CONSUMIDOR_FINAL_DOC_NUMBER = 0;
const CONSUMIDOR_FINAL_IVA_CONDITION = 5;
const RESPONSABLE_INSCRIPTO_IVA_CONDITION = 1;
const CUIT_DOC_TYPE = 80;
const DEFAULT_TEST_TICKET_TOTAL = 100;

type CreateFiscalInvoiceInput = {
  business: IBusiness;
  saleId: string;
  createdAt: Date;
  total: number;
  baseTicketPayload: SaleTicketPayload;
};

type CreateAfipTestTicketInput = {
  business: IBusiness;
  requestedBy: string;
};

type CreatePdfInput = {
  html: string;
  fileName: string;
};

type CreatePdfContext = {
  fiscalInvoice: FiscalInvoice;
  environment: 'testing' | 'production';
  cuit: number;
};

type CreateVoucherInput = {
  business: IBusiness;
  createdAt: Date;
  total: number;
  documentType: number;
  documentNumber: number;
  conditionIvaReceptorId: number;
  createPdf?: (context: CreatePdfContext) => Promise<CreatePdfInput> | CreatePdfInput;
};

export type AfipTestTicketResult = {
  environment: 'testing' | 'production';
  issuedAt: string;
  fiscalInvoice: FiscalInvoice;
  requestData: {
    cuit: number;
    pointOfSale: number;
    voucherType: number;
    documentType: number;
    documentNumber: number;
    conditionIvaReceptorId: number;
    total: number;
    currency: 'PES';
  };
};

function normalizeErrorMessage(error: unknown) {
  const responseData =
    typeof error === 'object' && error !== null && 'response' in error
      ? (error as { response?: { data?: unknown } }).response?.data
      : null;
  const sdkData =
    typeof error === 'object' && error !== null && 'data' in error
      ? (error as { data?: unknown }).data
      : null;
  const errorData = responseData ?? sdkData;

  if (typeof errorData === 'string' && errorData.trim()) {
    return errorData.trim();
  }

  if (typeof errorData === 'object' && errorData !== null) {
    const dataErrors =
      'data_errors' in errorData
        ? (errorData as { data_errors?: unknown }).data_errors
        : null;

    if (typeof dataErrors === 'object' && dataErrors !== null) {
      const missingCert = 'cert' in dataErrors;
      const missingKey = 'key' in dataErrors;

      if (missingCert && missingKey) {
        return 'Faltan el certificado y la clave privada de AFIP SDK. Configurá AFIPSDK_CERT/AFIPSDK_KEY o AFIPSDK_CERT_PATH/AFIPSDK_KEY_PATH.';
      }
    }

    const message =
      'message' in errorData
        ? (errorData as { message?: unknown }).message
        : 'error' in errorData
          ? (errorData as { error?: unknown }).error
          : null;

    if (typeof message === 'string' && message.trim()) {
      return message.trim();
    }

    try {
      return JSON.stringify(errorData);
    } catch {
      return 'AFIP SDK rechazó la solicitud';
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  return 'Falló la conexión con ARCA';
}

function getAccessToken(business: IBusiness) {
  if (business.arcaTokenEncrypted) {
    return decryptString(business.arcaTokenEncrypted);
  }

  const fallback = process.env.AFIPSDK_ACCESS_TOKEN?.trim();

  if (fallback) {
    return fallback;
  }

  throw new AppError(
    'No hay token de Afip SDK configurado para facturar con ARCA',
    400,
  );
}

function getBusinessCuit(business: IBusiness) {
  const configured = business.arcaCuil?.trim() || process.env.AFIPSDK_CUIT?.trim();

  if (!configured) {
    return DEFAULT_DEVELOPMENT_CUIT;
  }

  const normalized = Number(configured.replace(/\D/g, ''));

  if (!Number.isFinite(normalized)) {
    throw new AppError('El CUIL configurado para ARCA es inválido', 400);
  }

  return normalized;
}

function normalizePem(value: string) {
  return value.replace(/\\n/g, '\n').trim();
}

function getPemCredential(envName: string, pathEnvName: string) {
  const rawValue = process.env[envName]?.trim();

  if (rawValue) {
    return normalizePem(rawValue);
  }

  const filePath = process.env[pathEnvName]?.trim();

  if (filePath) {
    return readFileSync(filePath, 'utf8').trim();
  }

  return null;
}

function getCertificateCredentials() {
  const cert = getPemCredential('AFIPSDK_CERT', 'AFIPSDK_CERT_PATH');
  const key = getPemCredential('AFIPSDK_KEY', 'AFIPSDK_KEY_PATH');

  if (!cert || !key) {
    throw new AppError(
      'Faltan el certificado y la clave privada de AFIP SDK. Configurá AFIPSDK_CERT/AFIPSDK_KEY o AFIPSDK_CERT_PATH/AFIPSDK_KEY_PATH.',
      400,
    );
  }

  return { cert, key };
}

function formatVoucherDate(date: Date) {
  return Number(
    new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, ''),
  );
}

function normalizeAfipDate(value: unknown) {
  const raw = String(value ?? '').trim();

  if (/^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }

  return raw;
}

function buildPdfName(input: { saleId: string; businessName: string; billed: boolean }) {
  const base = input.billed ? 'factura' : 'ticket';
  const safeBusiness = input.businessName
    .normalize('NFD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');

  return `${base}-${safeBusiness || 'Milan'}-${input.saleId}`;
}

function resolveInvoiceReceiver(payload: SaleTicketPayload) {
  const documentType = Number(payload.customer?.documentType);
  const documentNumber = Number(String(payload.customer?.documentNumber ?? '').replace(/\D/g, ''));
  const conditionIvaReceptorId = Number(payload.customer?.conditionIvaReceptorId ?? CONSUMIDOR_FINAL_IVA_CONDITION);

  if (Number.isFinite(documentType) && documentType > 0 && Number.isFinite(documentNumber) && documentNumber > 0) {
    return {
      documentType,
      documentNumber,
      conditionIvaReceptorId: Number.isFinite(conditionIvaReceptorId) && conditionIvaReceptorId > 0
        ? conditionIvaReceptorId
        : CONSUMIDOR_FINAL_IVA_CONDITION,
    };
  }

  return {
    documentType: CONSUMIDOR_FINAL_DOC_TYPE,
    documentNumber: CONSUMIDOR_FINAL_DOC_NUMBER,
    conditionIvaReceptorId: CONSUMIDOR_FINAL_IVA_CONDITION,
  };
}

function resolveVoucherType(input: {
  documentType: number;
  conditionIvaReceptorId: number;
}) {
  const configured = process.env.AFIPSDK_VOUCHER_TYPE?.trim();

  if (configured) {
    return Number(configured);
  }

  if (
    input.documentType === CUIT_DOC_TYPE &&
    input.conditionIvaReceptorId === RESPONSABLE_INSCRIPTO_IVA_CONDITION
  ) {
    return FACTURA_A_VOUCHER_TYPE;
  }

  return FACTURA_C_VOUCHER_TYPE;
}

function resolveVatAliquotId(taxRate: number) {
  const normalized = roundAmount(taxRate, 2);

  if (normalized === 27) return 6;
  if (normalized === 21) return 5;
  if (normalized === 10.5) return 4;
  if (normalized === 5) return 8;
  if (normalized === 2.5) return 9;

  return 5;
}

function buildVoucherAmounts(input: {
  total: number;
  voucherType: number;
  taxRate: number;
}) {
  const total = roundAmount(input.total);
  const taxRate = Number(input.taxRate);

  if (input.voucherType === FACTURA_A_VOUCHER_TYPE && Number.isFinite(taxRate) && taxRate > 0) {
    const netAmount = roundAmount(total / (1 + taxRate / 100));
    const vatAmount = roundAmount(total - netAmount);

    return {
      ImpTotal: total,
      ImpTotConc: 0,
      ImpNeto: netAmount,
      ImpOpEx: 0,
      ImpIVA: vatAmount,
      ImpTrib: 0,
      Iva: [
        {
          Id: resolveVatAliquotId(taxRate),
          BaseImp: netAmount,
          Importe: vatAmount,
        },
      ],
    };
  }

  return {
    ImpTotal: total,
    ImpTotConc: 0,
    ImpNeto: total,
    ImpOpEx: 0,
    ImpIVA: 0,
    ImpTrib: 0,
  };
}

export class AfipBillingService {
  private async createVoucher(input: CreateVoucherInput) {
    const accessToken = getAccessToken(input.business);
    const { cert, key } = getCertificateCredentials();
    const cuit = getBusinessCuit(input.business);
    const pointOfSale = Number(process.env.AFIPSDK_POS_NUMBER ?? DEFAULT_POINT_OF_SALE);
    const voucherType = resolveVoucherType({
      documentType: input.documentType,
      conditionIvaReceptorId: input.conditionIvaReceptorId,
    });
    const production = process.env.AFIPSDK_PRODUCTION === 'true';

    const afip = new Afip({
      CUIT: cuit,
      access_token: accessToken,
      cert,
      key,
      production,
    });

    try {
      const lastVoucher = await afip.ElectronicBilling.getLastVoucher(pointOfSale, voucherType);
      const voucherNumber = Number(lastVoucher ?? 0) + 1;
      const voucherAmounts = buildVoucherAmounts({
        total: input.total,
        voucherType,
        taxRate: input.business.taxRate,
      });

      const voucherResponse = await afip.ElectronicBilling.createVoucher({
        CantReg: 1,
        PtoVta: pointOfSale,
        CbteTipo: voucherType,
        Concepto: 1,
        DocTipo: input.documentType,
        DocNro: input.documentNumber,
        CbteDesde: voucherNumber,
        CbteHasta: voucherNumber,
        CbteFch: formatVoucherDate(input.createdAt),
        ...voucherAmounts,
        MonId: 'PES',
        MonCotiz: 1,
        CondicionIVAReceptorId: input.conditionIvaReceptorId,
      });

      let fiscalInvoice: FiscalInvoice = {
        provider: 'arca',
        pointOfSale,
        voucherType,
        voucherNumber,
        cae: String(voucherResponse?.CAE ?? ''),
        caeDueDate: normalizeAfipDate(voucherResponse?.CAEFchVto),
        documentType: input.documentType,
        documentNumber: input.documentNumber,
        total: roundAmount(input.total),
        currency: 'PES',
        pdfUrl: null,
      };
      const environment = production ? 'production' as const : 'testing' as const;

      if (input.createPdf) {
        try {
          const pdfInput = await input.createPdf({
            fiscalInvoice,
            environment,
            cuit,
          });
          const pdf = await afip.ElectronicBilling.createPDF({
            html: pdfInput.html,
            file_name: pdfInput.fileName,
            options: {
              width: 3.15,
              marginLeft: 0,
              marginRight: 0,
              marginTop: 0,
              marginBottom: 0.1,
            },
          });

          fiscalInvoice = {
            ...fiscalInvoice,
            pdfUrl: typeof pdf?.file === 'string' ? pdf.file : null,
          };
        } catch {
          // Si el PDF no se puede crear seguimos con el comprobante emitido.
        }
      }

      return {
        environment,
        issuedAt: input.createdAt.toISOString(),
        cuit,
        pointOfSale,
        voucherType,
        conditionIvaReceptorId: input.conditionIvaReceptorId,
        total: roundAmount(input.total),
        fiscalInvoice,
      };
    } catch (error) {
      throw new AppError(normalizeErrorMessage(error), 502);
    }
  }

  async createFiscalInvoice(input: CreateFiscalInvoiceInput) {
    const receiver = resolveInvoiceReceiver(input.baseTicketPayload);
    const fiscalCreatedAt = input.createdAt.toISOString();

    const result = await this.createVoucher({
      business: input.business,
      createdAt: input.createdAt,
      total: input.total,
      documentType: receiver.documentType,
      documentNumber: receiver.documentNumber,
      conditionIvaReceptorId: receiver.conditionIvaReceptorId,
      createPdf: async ({ fiscalInvoice }) => {
        const ticketPayload: SaleTicketPayload = {
          ...input.baseTicketPayload,
          createdAt: fiscalCreatedAt,
          billingStatus: 'billed',
          billingError: null,
          fiscalInvoice,
        };
        const qrUrl = buildArcaQrUrl({
          businessCuil: ticketPayload.businessCuil,
          createdAt: ticketPayload.createdAt,
          fiscalInvoice,
        });
        const qrDataUrl = await buildArcaQrDataUrl({
          businessCuil: ticketPayload.businessCuil,
          createdAt: ticketPayload.createdAt,
          fiscalInvoice,
        });

        return {
          html: buildSaleTicketHtmlWithOptions(ticketPayload, {
            qrDataUrl,
            qrUrl,
          }),
          fileName: buildPdfName({
            saleId: input.saleId,
            businessName: input.business.name,
            billed: true,
          }),
        };
      },
    });

    const ticketPayload: SaleTicketPayload = {
      ...input.baseTicketPayload,
      createdAt: fiscalCreatedAt,
      billingStatus: 'billed',
      billingError: null,
      fiscalInvoice: result.fiscalInvoice,
    };

    return {
      billingStatus: 'billed' as const,
      billingError: null,
      fiscalInvoice: result.fiscalInvoice,
      ticketPayload,
    };
  }

  async createTestFiscalTicket(input: CreateAfipTestTicketInput): Promise<AfipTestTicketResult> {
    const createdAt = new Date();
    const result = await this.createVoucher({
      business: input.business,
      createdAt,
      total: DEFAULT_TEST_TICKET_TOTAL,
      documentType: CONSUMIDOR_FINAL_DOC_TYPE,
      documentNumber: CONSUMIDOR_FINAL_DOC_NUMBER,
      conditionIvaReceptorId: CONSUMIDOR_FINAL_IVA_CONDITION,
      createPdf: ({ fiscalInvoice, environment, cuit }) => ({
        html: buildAfipTestTicketHtml({
          businessName: input.business.name,
          businessAddress: input.business.address,
          businessCuil: input.business.arcaCuil ?? null,
          createdAt: createdAt.toISOString(),
          requestedBy: input.requestedBy,
          total: DEFAULT_TEST_TICKET_TOTAL,
          environment,
          cuit,
          fiscalInvoice,
        }),
        fileName: buildPdfName({
          saleId: `prueba-${createdAt.getTime()}`,
          businessName: input.business.name,
          billed: true,
        }),
      }),
    });

    return {
      environment: result.environment,
      issuedAt: result.issuedAt,
      fiscalInvoice: result.fiscalInvoice,
      requestData: {
        cuit: result.cuit,
        pointOfSale: result.pointOfSale,
        voucherType: result.voucherType,
        documentType: CONSUMIDOR_FINAL_DOC_TYPE,
        documentNumber: CONSUMIDOR_FINAL_DOC_NUMBER,
        conditionIvaReceptorId: result.conditionIvaReceptorId,
        total: result.total,
        currency: 'PES',
      },
    };
  }
}

export const afipBillingService = new AfipBillingService();
