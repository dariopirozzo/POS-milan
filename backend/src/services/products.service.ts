import mongoose, { ClientSession } from 'mongoose';
import { Supplier } from '../models/Supplier';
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
  stock?: number;
  minimumStock?: number;
  vatTreatment?: VatTreatment | null;
}

async function normalizeAndValidateBarcodes(
  businessId: string,
  input: Pick<CreateProductInput, 'barcode' | 'alternateBarcodes'>,
  excludeId?: string
) {
  const normalize = (code: string) => code.replace(/\s+/g, '');
  const barcode = input.barcode === undefined ? undefined : normalize(input.barcode);
  const alternateBarcodes = input.alternateBarcodes && [...new Set(
    input.alternateBarcodes.map(normalize).filter((code) => code && code !== barcode)
  )];
  const codes = [...(alternateBarcodes ?? [])];
  if (barcode) codes.push(barcode);

  if (codes.length) {
    const conflict = await productRepository.findByAnyBarcode(businessId, codes, excludeId);
    if (conflict) {
      throw new AppError(`El EAN ya está en uso en el producto "${conflict.name}"`, 409);
    }
  }

  return { barcode, alternateBarcodes };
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
    const barcodes = await normalizeAndValidateBarcodes(businessId, input);
    return mongoose.connection.transaction(async (session) => {
      const category = await validateProductCategory(businessId, input.category ?? 'SIN RUBRO', session);
      const supplier = await resolveProductSupplier(businessId, input.supplierId, session);
      return productRepository.create({
        businessId,
        ...input,
        vatTreatment: input.vatTreatment ?? 21,
        ...barcodes,
        category,
        ...supplier,
      }, session);
    });
  }

  async updateProduct(businessId: string, productId: string, input: UpdateProductInput) {
    let data = input;
    if (input.barcode !== undefined || input.alternateBarcodes !== undefined) {
      const current = await productRepository.findByIdAndBusiness(productId, businessId);
      if (!current) throw new AppError('Producto no encontrado', 404);
      const barcodes = await normalizeAndValidateBarcodes(businessId, {
        barcode: input.barcode ?? current.barcode,
        alternateBarcodes: input.alternateBarcodes ?? current.alternateBarcodes,
      }, productId);
      data = { ...data, ...barcodes };
    }
    const categoryInput = input.category;
    if (categoryInput !== undefined || input.supplierId !== undefined) {
      return mongoose.connection.transaction(async (session) => {
        const current = await productRepository.findByIdAndBusiness(productId, businessId, session);
        if (!current) throw new AppError('Producto no encontrado', 404);
        if (categoryInput !== undefined) {
          const category = await validateProductCategory(businessId, categoryInput, session, current.category);
          data = { ...data, category };
        }
        const supplier = await resolveProductSupplier(businessId, input.supplierId, session, current.supplierId?.toString());
        const updated = await productRepository.updateByIdAndBusiness(productId, businessId, { ...data, ...supplier }, session);
        if (!updated) throw new AppError('Producto no encontrado', 404);
        return updated;
      });
    }
    const updated = await productRepository.updateByIdAndBusiness(productId, businessId, data);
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
