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

interface UpdateProductData {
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

  async findPricesByIds(businessId: string, productIds: string[], session?: ClientSession) {
    return Product.find({ businessId, _id: { $in: productIds } })
      .select('name cost price profitPercentage')
      .session(session ?? null)
      .lean();
  }

  async updatePrices(
    businessId: string,
    changes: { productId: string; price: number; profitPercentage: number }[],
    session: ClientSession,
  ) {
    return Product.bulkWrite(changes.map(({ productId, price, profitPercentage }) => ({
      updateOne: {
        filter: { _id: productId, businessId },
        update: { $set: { price, profitPercentage } },
      },
    })), { session });
  }

  async findByAnyBarcode(businessId: string, codes: string[], excludeId?: string, session?: ClientSession) {
    return Product.findOne({
      businessId,
      ...(excludeId && { _id: { $ne: excludeId } }),
      $or: [{ barcode: { $in: codes } }, { alternateBarcodes: { $in: codes } }],
    }).select('name').session(session ?? null);
  }

  async updateByIdAndBusiness(productId: string, businessId: string, data: UpdateProductData, session?: ClientSession) {
    return Product.findOneAndUpdate(
      {
        _id: productId,
        businessId,
      },
      data,
      { new: true, session }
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
