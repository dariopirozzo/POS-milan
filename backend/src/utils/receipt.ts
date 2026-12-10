import type { VatTreatment } from '../models/Product';
import type { InvoiceLetter } from './fiscal-recipient';
import { type FiscalInvoice, type InvoiceType, type PaymentAllocation, type PaymentMethod, roundAmount } from './sales';

// Xprinter XP-58IIH, with 46 mm of content inside the 48 mm print head.
const THERMAL_PAPER_WIDTH_MM = 58;
const THERMAL_MARGIN_MM = 6;
const thermalPageSizingScript = `<script>
  const ticket = document.querySelector("main");
  const pageStyle = document.createElement("style");
  document.head.append(pageStyle);
  function sizeThermalPage() {
    const height = Math.ceil(ticket.getBoundingClientRect().height * 25.4 / 96) + 1;
    pageStyle.textContent = "@page { size: ${THERMAL_PAPER_WIDTH_MM}mm " + height + "mm; margin: 0; }";
  }
  sizeThermalPage();
  window.addEventListener("load", sizeThermalPage);
  window.addEventListener("beforeprint", sizeThermalPage);
</script>`;

export type TicketLineItem = {
  productId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  barcode?: string | null;
  vatTreatment?: VatTreatment | null;
};

export type SaleTicketCustomer = {
  id?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  documentType?: number | null;
  documentNumber?: string | null;
  conditionIvaReceptorId?: number | null;
  address?: string | null;
};

export type SaleTicketPayload = {
  type: 'sale_ticket';
  saleId: string;
  businessId: string;
  businessName: string;
  businessAddress: string;
  businessCuil: string | null;
  taxRate: number;
  ticketNumber: number;
  createdAt: string;
  invoiceType: InvoiceType;
  invoiceLetter?: InvoiceLetter;
  recipientIvaLabel?: string;
  recipientLegend?: string;
  paymentMethod: PaymentMethod;
  paymentBreakdown: PaymentAllocation[];
  initialPayment?: number | null;
  cashRegisterSessionId: string | null;
  customer: SaleTicketCustomer | null;
  items: TicketLineItem[];
  subtotal: number;
  discountPercentage: number;
  discountAmount: number;
  total: number;
  billingStatus: 'not_applicable' | 'pending' | 'billed';
  billingError: string | null;
  fiscalInvoice: FiscalInvoice | null;
};

export type AfipTestTicketPayload = {
  businessName: string;
  businessAddress: string;
  businessCuil: string | null;
  createdAt: string;
  requestedBy: string;
  total: number;
  environment: 'testing' | 'production';
  cuit: number;
  fiscalInvoice: FiscalInvoice;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2,
  }).format(value);
}

function formatTicketAmount(value: number) {
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundAmount(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatTicketDate(value: string, fiscalDate?: string) {
  if (fiscalDate) return fiscalDate.split('-').reverse().join('/');
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(value));
}

function formatTicketTime(value: string) {
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date(value));
}

function paymentLabel(method: PaymentMethod | PaymentAllocation['method']) {
  switch (method) {
    case 'cash':
      return 'EFECTIVO';
    case 'transfer':
      return 'TRANSFERENCIA';
    case 'credit_card':
      return 'TARJETA DE CREDITO';
    case 'debit_card':
      return 'TARJETA DE DEBITO';
    case 'mixed':
      return 'PAGO MIXTO';
    default:
      return String(method).toUpperCase();
  }
}

function invoiceLabel(payload: Pick<SaleTicketPayload, 'invoiceType' | 'fiscalInvoice' | 'invoiceLetter'>) {
  if (payload.fiscalInvoice?.voucherType === 1) {
    return 'FACTURA A';
  }

  if (payload.fiscalInvoice?.voucherType === 6) {
    return 'FACTURA B';
  }

  if (payload.fiscalInvoice?.voucherType === 51) {
    return payload.invoiceLetter === 'A' || payload.fiscalInvoice.issuerName ? 'FACTURA A' : 'FACTURA M';
  }

  if (payload.fiscalInvoice?.voucherType === 11) {
    return 'FACTURA C';
  }

  return payload.invoiceType === 'fiscal_ticket' ? 'TICKET FISCAL' : 'TICKET INTERNO';
}

function formatTicketCode(payload: SaleTicketPayload) {
  const code = payload.fiscalInvoice?.voucherType ?? (payload.invoiceType === 'fiscal_ticket' ? 11 : 0);
  return String(code).padStart(3, '0');
}

function formatPointOfSale(payload: SaleTicketPayload) {
  const pointOfSale = payload.fiscalInvoice?.pointOfSale ?? 1;
  return String(pointOfSale).padStart(5, '0');
}

function formatTicketNumber(value: number) {
  return String(value).padStart(8, '0');
}

function customerDocumentTypeLabel(documentType?: number | null) {
  switch (documentType) {
    case 80:
      return 'CUIT';
    case 86:
      return 'CUIL';
    case 87:
      return 'CDI';
    case 91:
      return 'Cédula extranjera';
    case 94:
      return 'Pasaporte';
    case 96:
      return 'DNI';
    case 99:
      return 'DOC';
    default:
      return 'DOC';
  }
}

function buildCustomerRows(customer: SaleTicketCustomer | null, ivaLabel?: string) {
  if (!customer) {
    return '';
  }

  const documentNumber = customer.documentNumber?.trim();
  const address = customer.address?.trim();

  return `
      ${customer.name ? `<div class="line">CLIENTE: ${escapeHtml(customer.name.toUpperCase())}</div>` : ''}
      ${ivaLabel ? `<div class="line">${escapeHtml(ivaLabel)}</div>` : ''}
      ${documentNumber ? `<div class="line">${escapeHtml(customerDocumentTypeLabel(customer.documentType))}: ${escapeHtml(documentNumber)}</div>` : ''}
      ${address ? `<div class="line">DOMICILIO: ${escapeHtml(address.toUpperCase())}</div>` : ''}`;
}

function formatTaxRateLabel(taxRate: number) {
  const normalized = roundAmount(taxRate, 2);
  return Number.isInteger(normalized) ? String(normalized) : String(normalized).replace(/\.?0+$/, '');
}

function calculateVatAmount(total: number, taxRate: number) {
  if (!Number.isFinite(taxRate) || taxRate <= 0) {
    return 0;
  }

  const netAmount = total / (1 + taxRate / 100);
  return roundAmount(total - netAmount);
}

function buildTicketItemRows(payload: SaleTicketPayload) {
  return payload.items
    .map(
      (item) => `
        <div class="item">
          <div class="line strong">${escapeHtml(item.description.toUpperCase())}</div>
          <div class="row">
            <span class="label">${escapeHtml(`${item.quantity} X ${formatTicketAmount(item.unitPrice)}`)}</span>
            <span class="value strong">${escapeHtml(formatTicketAmount(item.lineTotal))}</span>
          </div>
          ${item.barcode ? `<div class="subline">COD: ${escapeHtml(item.barcode)}</div>` : ''}
        </div>
      `,
    )
    .join('');
}

function buildPaymentRows(payload: SaleTicketPayload) {
  return payload.paymentBreakdown
    .map(
      (entry) => `
        <div class="row">
          <span class="label">${escapeHtml(paymentLabel(entry.method))}</span>
          <span class="value">${escapeHtml(formatTicketAmount(entry.amount))}</span>
        </div>
      `,
    )
    .join('');
}

export function buildSaleTicketHtml(payload: SaleTicketPayload) {
  return buildSaleTicketHtmlWithOptions(payload);
}

export function buildSaleTicketHtmlWithOptions(
  payload: SaleTicketPayload,
  options?: {
    qrDataUrl?: string | null;
    qrUrl?: string | null;
  },
) {
  const vatAmount = payload.fiscalInvoice?.vatAmount ?? calculateVatAmount(payload.total, payload.taxRate);
  const vatLabel = payload.fiscalInvoice?.voucherType === 6 ? 'IVA CONTENIDO'
    : payload.fiscalInvoice?.vatAmount !== undefined ? 'IVA' : `IVA ${formatTaxRateLabel(payload.taxRate)}%`;
  const showDiscount = payload.discountAmount > 0;
  const itemRows = buildTicketItemRows(payload);
  const paymentRows = buildPaymentRows(payload);
  const customerRows = buildCustomerRows(payload.customer, payload.recipientIvaLabel);
  const showConsumerLabel =
    payload.customer?.conditionIvaReceptorId
      ? payload.customer.conditionIvaReceptorId === 5
      : payload.invoiceType === 'consumer_final' || payload.fiscalInvoice?.documentType === 99;

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Ticket ${escapeHtml(formatTicketNumber(payload.fiscalInvoice?.voucherNumber ?? payload.ticketNumber))}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #fff;
        color: #111;
        font-family: "Courier New", Courier, monospace;
      }
      body {
        text-transform: uppercase;
      }
      .ticket {
        width: ${THERMAL_PAPER_WIDTH_MM}mm;
        margin: 0 auto;
        padding: 5mm ${THERMAL_MARGIN_MM}mm 12mm;
        font-size: 10px;
        line-height: 1.25;
        overflow-wrap: anywhere;
      }
      .store-name {
        font-size: 20px;
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .line,
      .subline {
        margin: 1px 0;
      }
      .separator {
        border-top: 1px dashed #111;
        margin: 6px 0;
      }
      .row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 5px;
        margin: 1px 0;
      }
      .label {
        flex: 1 1 auto;
        min-width: 0;
        white-space: pre-wrap;
      }
      .value {
        flex: 0 0 auto;
        text-align: right;
        max-width: 55%;
      }
      .strong {
        font-weight: 700;
      }
      .item {
        margin-bottom: 5px;
      }
      .section-title {
        margin: 0 0 4px;
        font-weight: 700;
      }
      .total-row {
        font-size: 14px;
        font-weight: 700;
        margin-top: 3px;
      }
      .center {
        text-align: center;
      }
      .footer-legend {
        margin-top: 6px;
        font-weight: 700;
      }
      .qr-block {
        margin-top: 6px;
        text-align: center;
      }
      .qr-block img {
        width: 30mm;
        height: 30mm;
        display: block;
        margin: 0 auto 6px;
      }
      .warning {
        font-weight: 700;
      }
      @page {
        margin: 0;
      }
      @media print {
        html, body {
          width: ${THERMAL_PAPER_WIDTH_MM}mm;
        }
        .ticket {
          width: ${THERMAL_PAPER_WIDTH_MM}mm;
        }
      }
    </style>
  </head>
  <body>
    <main class="ticket">
      <div class="store-name">${escapeHtml(payload.businessName.toUpperCase())}</div>
      ${payload.fiscalInvoice?.issuerName ? `<div class="line">${escapeHtml(payload.fiscalInvoice.issuerName)}</div>` : ''}
      ${payload.businessAddress ? `<div class="line">${escapeHtml(payload.businessAddress.toUpperCase())}</div>` : ''}
      ${payload.businessCuil ? `<div class="line">CUIT NRO.: ${escapeHtml(payload.businessCuil)}</div>` : ''}
      ${payload.fiscalInvoice?.issuerVatLabel ? `<div class="line">${escapeHtml(payload.fiscalInvoice.issuerVatLabel)}</div>` : ''}
      ${payload.fiscalInvoice?.issuerGrossIncomeRegistration ? `<div class="line">IIBB: ${escapeHtml(payload.fiscalInvoice.issuerGrossIncomeRegistration)}</div>` : ''}
      ${payload.fiscalInvoice?.issuerActivityStartDate ? `<div class="line">INICIO DE ACTIVIDADES: ${escapeHtml(formatTicketDate(payload.createdAt, payload.fiscalInvoice.issuerActivityStartDate))}</div>` : ''}
      ${showConsumerLabel ? '<div class="line">A CONSUMIDOR FINAL</div>' : ''}
      ${customerRows}

      <div class="separator"></div>

      <div class="line">COD. ${escapeHtml(formatTicketCode(payload))} - ${escapeHtml(invoiceLabel(payload))}</div>
      ${payload.fiscalInvoice?.legend ? `<div class="line">${escapeHtml(payload.fiscalInvoice.legend)}</div>` : ''}
      ${payload.recipientLegend ? `<div class="line">${escapeHtml(payload.recipientLegend)}</div>` : ''}
      <div class="line">P.V. ${escapeHtml(formatPointOfSale(payload))} T. ${escapeHtml(formatTicketNumber(payload.fiscalInvoice?.voucherNumber ?? payload.ticketNumber))}</div>
      <div class="line">${escapeHtml(formatTicketDate(payload.createdAt, payload.fiscalInvoice?.fiscalDate))} · ${escapeHtml(formatTicketTime(payload.createdAt))}</div>

      <div class="separator"></div>

      ${itemRows}

      <div class="separator"></div>

      <div class="row">
        <span class="label strong">SUBTOTAL</span>
        <span class="value strong">${escapeHtml(formatTicketAmount(payload.subtotal))}</span>
      </div>
      ${
        showDiscount
          ? `
      <div class="row">
        <span class="label">DESCUENTO ${escapeHtml(formatTicketAmount(payload.discountPercentage))}%</span>
        <span class="value">-${escapeHtml(formatTicketAmount(payload.discountAmount))}</span>
      </div>`
          : ''
      }

      <div class="separator"></div>

      <div class="section-title">RECIBIMOS</div>
      ${paymentRows}

      <div class="separator"></div>

      <div class="row total-row">
        <span class="label">TOTAL</span>
        <span class="value">${escapeHtml(formatTicketAmount(payload.total))}</span>
      </div>
      ${
        payload.initialPayment != null && payload.initialPayment < payload.total
          ? `
      <div class="row">
        <span class="label strong">SALDO PENDIENTE</span>
        <span class="value strong">${escapeHtml(formatTicketAmount(roundAmount(payload.total - payload.initialPayment)))}</span>
      </div>`
          : ''
      }

      <div class="separator"></div>

      ${
        payload.billingStatus === 'pending'
          ? `
            <div class="warning">PENDIENTE DE FACTURACION</div>
            <div class="subline">${escapeHtml((payload.billingError ?? 'FALLO LA CONEXION CON ARCA').toUpperCase())}</div>
            <div class="separator"></div>
          `
          : ''
      }

      <div class="center footer-legend">REGIMEN DE TRANSPARENCIA FISCAL AL CONSUMIDOR (LEY 27.743)</div>
      ${(payload.fiscalInvoice?.voucherType === 1 || payload.fiscalInvoice?.voucherType === 51)
        ? (payload.fiscalInvoice.vatBreakdown ?? []).map(({ rate, netAmount, vatAmount }) =>
          `<div class="center">NETO ${escapeHtml(formatTicketAmount(netAmount))} · IVA ${escapeHtml(formatTaxRateLabel(rate))}% ${escapeHtml(formatTicketAmount(vatAmount))}</div>`).join('')
        : ''}
      <div class="center">${escapeHtml(vatLabel)}: ${escapeHtml(formatTicketAmount(vatAmount))}</div>

      ${
        options?.qrDataUrl
          ? `
            <div class="qr-block">
              <img src="${options.qrDataUrl}" alt="QR ARCA" />
            </div>
          `
          : ''
      }

      ${
        payload.fiscalInvoice
          ? `
            <div class="center strong">CAE ${escapeHtml(payload.fiscalInvoice.cae)}</div>
            <div class="center">VTO. CAE ${escapeHtml(payload.fiscalInvoice.caeDueDate)}</div>
          `
          : ''
      }
    </main>
    ${thermalPageSizingScript}
  </body>
</html>`;
}

export function buildAfipTestTicketHtml(payload: AfipTestTicketPayload) {
  const environmentLabel = payload.environment === 'production' ? 'Producción' : 'Homologación';

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Prueba fiscal ${escapeHtml(String(payload.fiscalInvoice.voucherNumber))}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: "Courier New", Courier, monospace;
        background: #ffffff;
        color: #111;
        text-transform: uppercase;
      }
      .ticket {
        width: ${THERMAL_PAPER_WIDTH_MM}mm;
        margin: 0 auto;
        padding: 5mm ${THERMAL_MARGIN_MM}mm 12mm;
        font-size: 10px;
        line-height: 1.25;
        overflow-wrap: anywhere;
      }
      .store-name {
        font-size: 18px;
        font-weight: 700;
      }
      .separator {
        border-top: 1px dashed #111;
        margin: 6px 0;
      }
      .row {
        display: flex;
        justify-content: space-between;
        gap: 5px;
        margin: 2px 0;
      }
      .value {
        max-width: 55%;
        text-align: right;
      }
      .total-row {
        font-size: 14px;
        font-weight: 700;
      }
      @page {
        margin: 0;
      }
    </style>
  </head>
  <body>
    <main class="ticket">
      <div class="store-name">${escapeHtml(payload.businessName.toUpperCase())}</div>
      <div>${escapeHtml(payload.businessAddress.toUpperCase())}</div>
      ${payload.businessCuil ? `<div>CUIT NRO.: ${escapeHtml(payload.businessCuil)}</div>` : ''}
      <div>PRUEBA FISCAL AFIP SDK</div>
      <div>${escapeHtml(formatDateTime(payload.createdAt).toUpperCase())}</div>

      <div class="separator"></div>

      <div class="row"><span>AMBIENTE</span><span class="value">${escapeHtml(environmentLabel.toUpperCase())}</span></div>
      <div class="row"><span>SOLICITADO POR</span><span class="value">${escapeHtml(payload.requestedBy.toUpperCase())}</span></div>
      <div class="row"><span>CUIT EMISOR</span><span class="value">${escapeHtml(String(payload.cuit))}</span></div>
      <div class="row"><span>PTO. VENTA</span><span class="value">${payload.fiscalInvoice.pointOfSale}</span></div>
      <div class="row"><span>TIPO</span><span class="value">${payload.fiscalInvoice.voucherType}</span></div>
      <div class="row"><span>COMPROBANTE</span><span class="value">${payload.fiscalInvoice.voucherNumber}</span></div>
      <div class="row"><span>CAE</span><span class="value">${escapeHtml(payload.fiscalInvoice.cae)}</span></div>
      <div class="row"><span>VTO. CAE</span><span class="value">${escapeHtml(payload.fiscalInvoice.caeDueDate)}</span></div>

      <div class="separator"></div>

      <div class="row total-row"><span>TOTAL</span><span class="value">${escapeHtml(formatCurrency(payload.total))}</span></div>
    </main>
    ${thermalPageSizingScript}
  </body>
</html>`;
}
