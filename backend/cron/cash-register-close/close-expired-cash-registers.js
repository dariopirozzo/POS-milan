const mongoose = require('mongoose');

const CASH_REGISTER_COLLECTION = 'cashregistersessions';
const TIME_ZONE = process.env.BUSINESS_TIMEZONE || 'America/Argentina/Buenos_Aires';

const cashRegisterSessionSchema = new mongoose.Schema(
  {},
  {
    strict: false,
    collection: CASH_REGISTER_COLLECTION,
  }
);

const CashRegisterSession = mongoose.model(
  'CashRegisterSession',
  cashRegisterSessionSchema
);

function roundAmount(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function startOfBusinessDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const utcGuess = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    0,
    0,
    0
  );

  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    timeZoneName: 'longOffset',
    hour: '2-digit',
  }).formatToParts(new Date(utcGuess));
  const offset = offsetParts.find((part) => part.type === 'timeZoneName')?.value || 'GMT-03:00';
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offset);
  const offsetMinutes = match
    ? (match[1] === '+' ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3]))
    : -180;

  return new Date(utcGuess - offsetMinutes * 60_000);
}

async function connectDatabase() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables');
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });
}

function buildClosureTicketPayload(session, closedAt) {
  return {
    type: 'cash_register_closure',
    sessionId: String(session._id),
    openedAt: session.openedAt?.toISOString?.() || new Date(session.openedAt).toISOString(),
    closedAt: closedAt.toISOString(),
    operator: null,
    openingCash: roundAmount(session.openingCash ?? 0),
    expectedCash: roundAmount(session.expectedCash ?? 0),
    actualCash: roundAmount(session.expectedCash ?? 0),
    difference: 0,
    salesCount: Number(session.salesCount ?? 0),
    salesTotal: roundAmount(session.salesTotal ?? 0),
    paymentTotals: {
      cash: roundAmount(session.paymentTotals?.cash ?? 0),
      transfer: roundAmount(session.paymentTotals?.transfer ?? 0),
      credit_card: roundAmount(session.paymentTotals?.credit_card ?? 0),
      debit_card: roundAmount(session.paymentTotals?.debit_card ?? 0),
    },
    supplierPaymentTotals: {
      cash: roundAmount(session.supplierPaymentTotals?.cash ?? 0),
      transfer: roundAmount(session.supplierPaymentTotals?.transfer ?? 0),
      credit_card: roundAmount(session.supplierPaymentTotals?.credit_card ?? 0),
      debit_card: roundAmount(session.supplierPaymentTotals?.debit_card ?? 0),
    },
  };
}

async function run() {
  await connectDatabase();

  const cutoff = startOfBusinessDay();
  const sessions = await CashRegisterSession.find({
    status: 'open',
    openedAt: { $lt: cutoff },
  });

  const closedIds = [];

  for (const session of sessions) {
    const closedAt = cutoff;
    const actualCash = roundAmount(session.expectedCash);
    const result = await mongoose.connection.collection(CASH_REGISTER_COLLECTION).updateOne(
      {
        _id: session._id,
        status: 'open',
      },
      {
        $set: {
          status: 'closed',
          closeTrigger: 'scheduled',
          actualCash,
          difference: 0,
          closedAt,
          closureTicketPayload: buildClosureTicketPayload(session, closedAt),
          updatedAt: new Date(),
        },
      }
    );

    // Only report a closure once MongoDB has actually changed the document.
    if (result.modifiedCount === 1) {
      closedIds.push(String(session._id));
    }
  }

  console.log(
    JSON.stringify({
      event: 'cash-register.auto-close',
      cutoff: cutoff.toISOString(),
      closedCount: closedIds.length,
      closedIds,
    })
  );

  await mongoose.disconnect();
  process.exit(0);
}

run().catch(async (error) => {
  console.error('Automatic cash-register closure failed', error);
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
