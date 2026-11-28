import { SequenceCounter } from '../models/SequenceCounter';
import { productRepository } from '../repositories/product.repository';
import { AppError } from '../utils/appError';

export const PRODUCT_BARCODE_SEQUENCE = 'product_barcode';
const CODE_WIDTH = 5;

export function formatProductBarcode(value: number) {
  return String(value).padStart(CODE_WIDTH, '0');
}

export function getProductBarcodeSequenceValue(code: string) {
  if (!/^\d+$/.test(code)) return undefined;
  const value = Number(code);
  if (!Number.isSafeInteger(value) || value < 1 || code.length > formatProductBarcode(value).length) {
    return undefined;
  }
  return value;
}

function barcodeVariants(value: number) {
  const digits = String(value);
  // Older internal codes can have fewer leading zeroes.
  return Array.from({ length: Math.max(1, CODE_WIDTH - digits.length + 1) },
    (_, index) => digits.padStart(digits.length + index, '0'));
}

export async function generateProductBarcode(businessId: string) {
  const filter = { businessId, key: PRODUCT_BARCODE_SEQUENCE };
  await SequenceCounter.init();

  while (true) {
    let counter;
    try {
      counter = await SequenceCounter.findOneAndUpdate(
        filter,
        { $inc: { value: 1 } },
        { upsert: true, new: true },
      );
    } catch (error) {
      // Another request can create the counter during the first allocation.
      if (typeof error === 'object' && error && 'code' in error && error.code === 11000) continue;
      throw error;
    }

    if (!Number.isSafeInteger(counter.value)) {
      throw new AppError('Se agotó la numeración de códigos de barras', 409);
    }
    const occupied = await productRepository.findByAnyBarcode(businessId, barcodeVariants(counter.value));
    if (!occupied) return formatProductBarcode(counter.value);
  }
}
