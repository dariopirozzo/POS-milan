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
  category?: string;
  supplier?: string;
  cost: number;
  price: number;
  stock: number;
  minimumStock: number;
  vatTreatment?: VatTreatment | null;
}

interface UpdateProductInput {
  name?: string;
  barcode?: string;
  category?: string;
  supplier?: string;
  cost?: number;
  price?: number;
  stock?: number;
  minimumStock?: number;
  vatTreatment?: VatTreatment | null;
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
    return productRepository.create({
      businessId,
      ...input,
    });
  }

  async updateProduct(businessId: string, productId: string, input: UpdateProductInput) {
    const updated = await productRepository.updateByIdAndBusiness(productId, businessId, input);

    if (!updated) {
      throw new AppError('Producto no encontrado', 404);
    }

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
