import { ClientSession, FilterQuery, Types } from 'mongoose';
import { IProduct, Product, type VatTreatment } from '../models/Product';

interface ProductPaginationOptions {
  page: number;
  limit: number;
  category?: string;
  search?: string;
}

interface CreateProductData {
  businessId: string;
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

interface UpdateProductData {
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

export class ProductRepository {
  async listByBusiness(businessId: string, options: ProductPaginationOptions) {
    const { page, limit, category, search } = options;
    const skip = (page - 1) * limit;

    const query: FilterQuery<IProduct> = {
      businessId: new Types.ObjectId(businessId),
    };

    if (category) {
      query.category = category;
    }

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escapedSearch, $options: 'i' } },
        { alternateBarcodes: { $regex: `^${escapedSearch}$`, $options: 'i' } },
        { barcode: { $regex: `^${escapedSearch}$`, $options: 'i' } },
      ];
    }

    const [items, total] = await Promise.all([
      Product.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      Product.countDocuments(query),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async create(data: CreateProductData, session?: ClientSession) {
    const [product] = await Product.create([data], { session });
    return product;
  }

  async findByIdAndBusiness(productId: string, businessId: string, session?: ClientSession) {
    return Product.findOne({
      _id: productId,
      businessId,
    }).session(session || null);
  }

  async updateByIdAndBusiness(productId: string, businessId: string, data: UpdateProductData) {
    return Product.findOneAndUpdate(
      {
        _id: productId,
        businessId,
      },
      data,
      { new: true }
    );
  }

  async deleteByIdAndBusiness(productId: string, businessId: string) {
    return Product.findOneAndDelete({
      _id: productId,
      businessId,
    });
  }

  async findLowStockByBusiness(businessId: string) {
    return Product.find({
      businessId,
      $expr: { $lt: ['$stock', '$minimumStock'] },
    }).sort({ stock: 1 });
  }
}

export const productRepository = new ProductRepository();
