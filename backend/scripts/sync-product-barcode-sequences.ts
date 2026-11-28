import 'dotenv/config';
import mongoose from 'mongoose';
import { Business } from '../src/models/Business';
import { Product } from '../src/models/Product';
import { SequenceCounter } from '../src/models/SequenceCounter';
import {
  formatProductBarcode,
  getProductBarcodeSequenceValue,
  PRODUCT_BARCODE_SEQUENCE,
} from '../src/services/product-barcodes.service';

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Falta MONGODB_URI');
  const apply = process.argv.includes('--apply');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, autoCreate: false, autoIndex: false });

  try {
    if (apply) await SequenceCounter.createIndexes();
    console.log(JSON.stringify({ database: mongoose.connection.name, mode: apply ? 'apply' : 'dry-run' }));
    for await (const business of Business.find().select('name').lean().cursor()) {
      const filter = { businessId: business._id, key: PRODUCT_BARCODE_SEQUENCE };
      const counter = await SequenceCounter.findOne(filter).lean();
      const occupied = new Set<number>();
      const products = Product.find({ businessId: business._id }).select('barcode alternateBarcodes').lean().cursor();
      for await (const product of products) {
        for (const code of [product.barcode, ...(product.alternateBarcodes ?? [])]) {
          if (typeof code !== 'string') continue;
          const value = getProductBarcodeSequenceValue(code);
          if (value !== undefined) occupied.add(value);
        }
      }

      const previousValue = counter?.value ?? 0;
      let nextValue = previousValue + 1;
      while (occupied.has(nextValue)) nextValue += 1;
      if (!Number.isSafeInteger(nextValue)) throw new Error(`Secuencia agotada para ${business.name}`);

      const updated = apply ? await SequenceCounter.findOneAndUpdate(
        filter,
        { $max: { value: nextValue - 1 } },
        { upsert: true, new: true },
      ) : null;
      if (updated) {
        nextValue = updated.value + 1;
        while (occupied.has(nextValue)) nextValue += 1;
      }
      console.log(JSON.stringify({
        business: business.name,
        businessId: business._id,
        previousValue,
        occupiedNumbers: occupied.size,
        nextBarcode: formatProductBarcode(nextValue),
      }));
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
