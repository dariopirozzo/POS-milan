import 'dotenv/config';
import mongoose from 'mongoose';
import { Product } from '../src/models/Product';

// npx tsx scripts/migrate-product-profit-percentages.ts [--apply]
// Default mode is a report-only dry run. Percentage is markup over cost.
async function main() {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Falta MONGODB_URI');

  await mongoose.connect(uri);
  let migrated = 0;
  let zeroCost = 0;
  let invalid = 0;
  let conflicts = 0;
  try {
    const cursor = Product.find()
      .select('_id name cost price profitPercentage').lean().cursor();
    for await (const product of cursor) {
      const { cost, price } = product;
      const previousPercentage = product.profitPercentage;
      if (Number.isInteger(previousPercentage)) continue;
      if (!Number.isFinite(cost) || !Number.isFinite(price) || cost < 0 || price < 0) {
        invalid += 1;
        console.warn(`Dato inválido; omitido: ${product._id} ${product.name}`);
        continue;
      }
      const profitPercentage = Math.round(previousPercentage ?? (cost > 0 ? ((price - cost) / cost) * 100 : 0));
      if (!Number.isInteger(profitPercentage) || profitPercentage < -100) {
        invalid += 1;
        console.warn(`Porcentaje inválido; omitido: ${product._id} ${product.name}`);
        continue;
      }
      if (cost === 0) zeroCost += 1;
      if (apply) {
        const result = await Product.updateOne(
          { _id: product._id, cost, price, profitPercentage: previousPercentage ?? null },
          { $set: { profitPercentage } },
          { timestamps: false },
        );
        if (!result.modifiedCount) {
          conflicts += 1;
          continue;
        }
      }
      migrated += 1;
    }
    console.log(JSON.stringify({ database: mongoose.connection.name, mode: apply ? 'apply' : 'dry-run', migrated, zeroCost, invalid, conflicts }, null, 2));
    if (invalid || conflicts) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
