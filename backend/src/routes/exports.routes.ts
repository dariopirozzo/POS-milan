import { Router, json } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../middlewares/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/appError';
import { buildExcel } from '../services/exports/xlsx';
import { salesHistoryService } from '../services/sales-history.service';
import { cashRegisterService } from '../services/cash-register.service';
import { ExcelSheet } from '../services/exports/xlsx';
import { listCashHistory } from '../services/cash-history.service';

export const exportsRoutes = Router();
exportsRoutes.use(authMiddleware);
const workbookSchema = z.object({
  sheets: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        headers: z.array(z.string().max(32767)).min(1).max(16384),
        rows: z
          .array(
            z.array(
              z.union([
                z.string().max(32767),
                z.number().finite(),
                z.boolean(),
                z.null(),
              ]),
            ),
          )
          .max(1048575),
      }),
    )
    .min(1)
    .max(30),
});

exportsRoutes.post(
  '/xlsx',
  json({ limit: '32mb' }),
  asyncHandler(async (req, res) => {
    const { sheets } = workbookSchema.parse(req.body);
    const buffer = await buildExcel(sheets);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="exportacion.xlsx"',
    );
    res.send(buffer);
  }),
);

const dateFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  dateStyle: 'short',
  timeStyle: 'short',
});
const date = (value: string | Date | null) =>
  value ? dateFormat.format(new Date(value)) : '';
const payments: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  debit_card: 'Débito',
  credit_card: 'Crédito',
  mixed: 'Mixto',
};
const rangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

exportsRoutes.get(
  '/:section',
  asyncHandler(async (req, res) => {
    if (!req.user?.businessId) throw new AppError('Unauthorized', 401);
    const { from, to } = rangeSchema.parse(req.query);
    const businessId = req.user.businessId;
    let sheet: ExcelSheet;
    const extraSheets: ExcelSheet[] = [];
    if (req.params.section === 'sales') {
      const { items, total } = await salesHistoryService.list(
        businessId,
        from,
        to,
        1,
        1048575,
      );
      if (total > 1048575)
        throw new AppError(
          'El período supera el máximo de filas de Excel. Elegí un período más corto.',
          400,
        );
      if (items.length !== total)
        throw new AppError(
          'El historial cambió durante la exportación. Volvé a intentarlo.',
          409,
        );
      sheet = {
        name: 'Ventas',
        headers: [
          'ID',
          'Fecha',
          'Origen',
          'Comprobante',
          'Número',
          'Cliente',
          'Operador',
          'Estado',
          'Medio de pago',
          'Unidades',
          'Total',
          'CAE',
        ],
        rows: items.map((row) => {
          if (!row) throw new AppError('No se pudo leer una venta', 500);
          const historical = 'historical' in row ? row.historical : undefined;
          return [
            row.id,
            date(row.createdAt),
            historical ? 'DSI' : 'Milan',
            historical?.document ?? 'Venta',
            historical?.number ?? String(row.ticketNumber ?? ''),
            row.customer?.name ?? '',
            row.soldBy?.name ?? '',
            row.status === 'cancelled'
              ? 'Anulada'
              : row.status === 'pending_billing'
                ? 'Pendiente de facturación'
                : 'Completada',
            historical?.paymentLabel ?? payments[row.paymentMethod ?? ''] ?? '',
            row.itemCount,
            row.total,
            historical?.cae ??
              ('fiscalInvoice' in row ? (row.fiscalInvoice?.cae ?? '') : ''),
          ];
        }),
      };
    } else if (req.params.section === 'cash-register') {
      const { items } = await listCashHistory(businessId, from, to, 1, 1048575);
      const summaryFrom =
        req.query.summaryFrom === undefined
          ? from
          : z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .parse(req.query.summaryFrom);
      const summary = await cashRegisterService.getSummaryByRange(
        businessId,
        summaryFrom,
        to,
        1048575,
      );
      const overview =
        req.query.includeCurrent === 'true'
          ? await cashRegisterService.getOverview(businessId)
          : null;
      extraSheets.push(
        {
          name: 'Resumen del período',
          headers: ['Concepto', 'Valor'],
          rows: [
            ['Desde', summaryFrom],
            ['Hasta', to],
            ['Ventas Milan', summary.salesTotal],
            ['Ventas DSI', summary.historicalCash.salesTotal],
            ['Egresos', summary.expenseTotal],
            ['Efectivo neto Milan', summary.cashNet],
            ['Aperturas Milan', summary.openingTotal],
            ['Aperturas DSI', summary.historicalCash.openingTotal],
          ],
        },
        {
          name: 'Ingresos Milan',
          headers: ['ID', 'Fecha', 'Concepto', 'Medio de pago', 'Importe'],
          rows: summary.incomes.map((row) => [
            row.id,
            date(row.createdAt),
            row.title,
            payments[row.subtitle] ?? row.subtitle,
            row.amount,
          ]),
        },
        {
          name: 'Egresos Milan',
          headers: [
            'ID',
            'Fecha',
            'Concepto',
            'Medio de pago',
            'Importe',
            'Nota',
          ],
          rows: summary.expenses.map((row) => [
            row.id,
            date(row.createdAt),
            row.title,
            payments[row.subtitle] ?? row.subtitle,
            row.amount,
            row.note,
          ]),
        },
        {
          name: 'Medios de pago DSI',
          headers: ['Medio de pago', 'Importe'],
          rows: summary.historicalCash.payments.map((row) => [
            row.label,
            row.amount,
          ]),
        },
      );
      const current = overview?.currentSession;
      if (current)
        extraSheets.push({
          name: 'Caja actual',
          headers: [
            'ID',
            'Apertura',
            'Efectivo inicial',
            'Ventas',
            'Efectivo esperado',
          ],
          rows: [
            [
              current.id,
              date(current.openedAt),
              current.openingCash,
              current.salesTotal,
              current.expectedCash,
            ],
          ],
        });

      sheet = {
        name: 'Cierres de caja',
        headers: [
          'ID',
          'Origen',
          'Apertura',
          'Cierre',
          'Efectivo inicial',
          'Efectivo contado',
          'Ventas Milan',
        ],
        rows: items.map((row) => [
          row.id,
          row.historical ? 'DSI' : 'Milan',
          date(row.openedAt),
          date(row.closedAt),
          row.openingCash,
          row.actualCash,
          row.historical ? null : row.salesTotal,
        ]),
      };
    } else {
      throw new AppError('Sección de exportación no encontrada', 404);
    }
    const buffer = await buildExcel([sheet, ...extraSheets]);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="exportacion.xlsx"',
    );
    res.send(buffer);
  }),
);
