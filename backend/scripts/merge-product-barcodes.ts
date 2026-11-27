import 'dotenv/config';
import mongoose, { Types } from 'mongoose';
import { Product } from '../src/models/Product';

// npx tsx scripts/merge-product-barcodes.ts --keep ID --duplicate ID [--apply | --dry-run]
async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => args[args.indexOf(flag) + 1];
  const keepId = args.includes('--keep') ? value('--keep') : '';
  const duplicateId = args.includes('--duplicate') ? value('--duplicate') : '';
  if (!Types.ObjectId.isValid(keepId) || !Types.ObjectId.isValid(duplicateId) || keepId === duplicateId) {
    throw new Error('Indicá dos IDs distintos con --keep y --duplicate');
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Falta MONGODB_URI');
  const apply = args.includes('--apply') && !args.includes('--dry-run');
  await mongoose.connect(uri);
  try {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const keep = await Product.findById(keepId).session(session);
        const duplicate = await Product.findById(duplicateId).session(session);
        if (!keep || !duplicate) throw new Error('Producto no encontrado');
        if (!keep.businessId.equals(duplicate.businessId)) throw new Error('Los productos deben pertenecer al mismo negocio');
        const codes = [...new Set([
          keep.barcode ?? '', ...(keep.alternateBarcodes ?? []),
          duplicate.barcode ?? '', ...(duplicate.alternateBarcodes ?? []),
        ].map(code => code.replace(/\s+/g, '')).filter(Boolean))];
        const barcode = keep.barcode?.replace(/\s+/g, '') || codes[0];
        const alternateBarcodes = codes.filter(code => code !== barcode);
        if (alternateBarcodes.length > 20) throw new Error('La fusión supera los 20 EAN alternativos');
        const conflict = await Product.findOne({
          businessId: keep.businessId,
          _id: { $nin: [keep._id, duplicate._id] },
          $or: [{ barcode: { $in: codes } }, { alternateBarcodes: { $in: codes } }],
        }).select('name').session(session);
        if (conflict) throw new Error(`EAN en uso por ${conflict.name}`);
        console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', keepId, duplicateId, barcode, alternateBarcodes }, null, 2));
        if (apply) {
          keep.barcode = barcode;
          keep.alternateBarcodes = alternateBarcodes;
          duplicate.barcode = undefined;
          duplicate.alternateBarcodes = [];
          await keep.save({ session });
          await duplicate.save({ session });
        }
      });
    } finally {
      await session.endSession();
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
