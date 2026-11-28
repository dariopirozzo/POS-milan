import mongoose, { ClientSession } from 'mongoose';
import { Supplier } from '../models/Supplier';
import { Business } from '../models/Business';
import { validateProductCategory } from './categories.service';
import type { VatTreatment } from '../models/Product';
import { productRepository } from '../repositories/product.repository';
import { AppError } from '../utils/appError';

interface ListProductsInput {
  page?: number;
  limit?: number;
  category?: string;
  search?: string;
}

interface CreateProductInput {
  name: string;
  barcode?: string;
  alternateBarcodes?: string[];
  category?: string;
  supplier?: string;
  supplierId?: string | null;
  cost: number;
  price: number;
  profitPercentage?: number;
  stock: number;
  minimumStock: number;
  vatTreatment?: VatTreatment | null;
}

interface UpdateProductInput {
  name?: string;
  barcode?: string;
  alternateBarcodes?: string[];
  category?: string;
  supplier?: string;
  supplierId?: string | null;
  cost?: number;
  price?: number;
  profitPercentage?: number;
  stock?: number;
  minimumStock?: number;
  vatTreatment?: VatTreatment | null;
}

async function normalizeAndValidateBarcodes(
  businessId: string,
  input: Pick<CreateProductInput, 'barcode' | 'alternateBarcodes'>,
  session: ClientSession,
  excludeId?: string,
) {
  const normalize = (code: string) => code.replace(/\s+/g, '');
  const barcode = input.barcode === undefined ? undefined : normalize(input.barcode);
  const alternateBarcodes = input.alternateBarcodes && [...new Set(
    input.alternateBarcodes.map(normalize).filter((code) => code && code !== barcode)
  )];
  const codes = [...(alternateBarcodes ?? [])];
  if (barcode) codes.push(barcode);

  if (codes.length) {
    const conflict = await productRepository.findByAnyBarcode(businessId, codes, excludeId, session);
    if (conflict) {
      throw new AppError(`El EAN ya está en uso en el producto "${conflict.name}"`, 409);
    }
  }

  return { barcode, alternateBarcodes };
}

// Serialize barcode changes so two product saves cannot both claim the same code.
async function lockBarcodeChanges(businessId: string, session: ClientSession) {
  await Business.updateOne({ _id: businessId }, { $inc: { barcodeRevision: 1 } }, { session, timestamps: false });
}

async function resolveProductSupplier(
  businessId: string,
  supplierId: string | null | undefined,
  session: ClientSession,
  currentId?: string
) {
  if (supplierId === undefined) return {};
  if (supplierId === null) return { supplierId: null, supplier: '' };
  const supplier = await Supplier.findOne({
    _id: supplierId,
    businessId,
    ...(supplierId.toLowerCase() !== currentId?.toLowerCase() && { inactive: { $ne: true } }),
  }).session(session);
  if (!supplier) throw new AppError('Seleccioná un proveedor activo de tu negocio', 400);
  return { supplierId, supplier: supplier.name };
}

export class ProductsService {
  async listProducts(businessId: string, input: ListProductsInput) {
    return productRepository.listByBusiness(businessId, {
      page: input.page || 1,
      limit: input.limit || 10,
      category: input.category,
      search: input.search,
    });
  }

  async createProduct(businessId: string, input: CreateProductInput) {
    const profitPercentage = input.profitPercentage ?? (input.cost > 0 ? Math.round(((input.price - input.cost) / input.cost) * 100) : 0);
    if (!Number.isInteger(profitPercentage) || profitPercentage < -100) throw new AppError('El porcentaje de ganancia debe ser un entero mayor o igual a -100', 400);
    const price = input.profitPercentage === undefined
      ? input.price
      : Number((input.cost * (1 + profitPercentage / 100)).toFixed(2));
    if (!Number.isFinite(price)) throw new AppError('El precio de venta es inválido', 400);
    return mongoose.connection.transaction(async (session) => {
      if (input.barcode || input.alternateBarcodes?.length) await lockBarcodeChanges(businessId, session);
      const barcodes = await normalizeAndValidateBarcodes(businessId, input, session);
      const category = await validateProductCategory(businessId, input.category ?? 'SIN RUBRO', session);
      const supplier = await resolveProductSupplier(businessId, input.supplierId, session);
      return productRepository.create({
        businessId,
        ...input,
        price,
        profitPercentage,
        vatTreatment: input.vatTreatment ?? 21,
        ...barcodes,
        category,
        ...supplier,
      }, session);
    });
  }

  async updateProduct(businessId: string, productId: string, input: UpdateProductInput) {
    const changesBarcodes = input.barcode !== undefined || input.alternateBarcodes !== undefined;
    if (changesBarcodes || input.category !== undefined || input.supplierId !== undefined) {
      return mongoose.connection.transaction(async (session) => {
        if (changesBarcodes) await lockBarcodeChanges(businessId, session);
        return this.applyProductUpdate(businessId, productId, input, session);
      });
    }
    return this.applyProductUpdate(businessId, productId, input);
  }

  private async applyProductUpdate(businessId: string, productId: string, input: UpdateProductInput, session?: ClientSession) {
    const currentProduct = await productRepository.findByIdAndBusiness(productId, businessId, session);
    if (!currentProduct) throw new AppError('Producto no encontrado', 404);
    const cost = input.cost ?? currentProduct.cost;
    const currentPercentage = Math.round(currentProduct.profitPercentage
      ?? (currentProduct.cost > 0 ? ((currentProduct.price - currentProduct.cost) / currentProduct.cost) * 100 : 0));
    const profitPercentage = input.profitPercentage ?? (input.price !== undefined && cost > 0
      ? Math.round(((input.price - cost) / cost) * 100)
      : currentPercentage);
    if (!Number.isInteger(profitPercentage) || profitPercentage < -100) throw new AppError('El porcentaje de ganancia debe ser un entero mayor o igual a -100', 400);
    let price = currentProduct.price;
    if (input.profitPercentage === undefined && input.price !== undefined) {
      price = input.price;
    } else if (cost !== currentProduct.cost || (cost > 0 && profitPercentage !== currentPercentage)) {
      price = Number((cost * (1 + profitPercentage / 100)).toFixed(2));
    }
    if (!Number.isFinite(price)) throw new AppError('El precio de venta es inválido', 400);
    const dataWithPrice = input.cost !== undefined || input.price !== undefined || input.profitPercentage !== undefined
      ? { ...input, cost, profitPercentage, price }
      : input;
    let data = dataWithPrice;
    if (session && (input.barcode !== undefined || input.alternateBarcodes !== undefined)) {
      const barcodes = await normalizeAndValidateBarcodes(businessId, {
        barcode: input.barcode ?? currentProduct.barcode,
        alternateBarcodes: input.alternateBarcodes ?? currentProduct.alternateBarcodes,
      }, session, productId);
      data = { ...dataWithPrice, ...barcodes };
    }
    if (session && input.category !== undefined) {
      const category = await validateProductCategory(businessId, input.category, session, currentProduct.category);
      data = { ...data, category };
    }
    const supplier = session
      ? await resolveProductSupplier(businessId, input.supplierId, session, currentProduct.supplierId?.toString())
      : {};
    const updated = await productRepository.updateByIdAndBusiness(productId, businessId, { ...data, ...supplier }, session);
    if (!updated) throw new AppError('Producto no encontrado', 404);
    return updated;
  }

  async deleteProduct(businessId: string, productId: string) {
    const deleted = await productRepository.deleteByIdAndBusiness(productId, businessId);

    if (!deleted) {
      throw new AppError('Producto no encontrado', 404);
    }

    return { deleted: true };
  }
}

export const productsService = new ProductsService();
