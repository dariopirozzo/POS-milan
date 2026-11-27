import mongoose from 'mongoose';

import '../src/models/Business';
import '../src/models/CashRegisterSession';
import '../src/models/Customer';
import '../src/models/DeveloperMessage';
import '../src/models/NotificationDismissal';
import '../src/models/Product';
import '../src/models/Purchase';
import '../src/models/PurchaseItem';
import '../src/models/PurchaseOrderDraft';
import '../src/models/Sale';
import '../src/models/SaleItem';
import '../src/models/SequenceCounter';
import '../src/models/StockMovement';
import '../src/models/SystemNotification';
import '../src/models/User';

const uri = 'mongodb://127.0.0.1:27028/milan-db?replicaSet=milanLocal';

async function initializeDatabase() {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    const models = Object.values(mongoose.models);
    await Promise.all(models.map((model) => model.init()));
    console.log(`milan-db lista con ${models.length} colecciones e índices.`);
  } finally {
    await mongoose.disconnect();
  }
}

initializeDatabase().catch((error) => {
  console.error('No se pudo preparar milan-db:', error);
  process.exitCode = 1;
});
