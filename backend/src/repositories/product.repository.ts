import { ClientSession, FilterQuery, Types } from 'mongoose';
import { IProduct, Product, type VatTreatment } from '../models/Product';

interface ProductPaginationOptions {
  stock?: 'in_stock' | 'out_of_stock' | 'low_stock';
  page: number;
  limit: number;
  category?: string;
  search?: string;
  barcode?: string;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function searchTokenPattern(token: string) {
  const variants: Record<string, string> = {
    a: 'aáàâäãåā', e: 'eéèêëē', i: 'iíìîïī', o: 'oóòôöõō',
    u: 'uúùûüū', n: 'nñ', c: 'cç',
  };
  return Array.from(token.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())
    .map(character => `${variants[character] ? `[${variants[character]}]` : escapeRegex(character)}\\p{M}*`)
    .join('');
}

function barcodePattern(value: string) {
  return new RegExp(`^\\s*${Array.from(value.replace(/\s+/g, '')).map(escapeRegex).join('\\s*')}\\s*$`, 'i');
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
    const { page, limit, category, search, barcode, stock } = options;
    const skip = (page - 1) * limit;

    const query: FilterQuery<IProduct> = {
      businessId: new Types.ObjectId(businessId),
    };

    if (stock === 'in_stock') query.stock = { $gt: 0 };
    if (stock === 'out_of_stock') query.stock = { $lte: 0 };
    if (stock === 'low_stock') {
      query.stock = { $gt: 0 };
      query.$expr = { $lt: ['$stock', { $ifNull: ['$minimumStock', 0] }] };
    }

    if (category) {
      const exactCategory = new RegExp(`^\\s*${escapeRegex(category)}\\s*$`);
      query.$and = [{ $or: category === 'SIN RUBRO'
        ? [{ category: exactCategory }, { category: null }, { category: /^\s*$/ }]
        : [{ category: exactCategory }] }];
    }

    if (barcode?.trim()) {
      const exactBarcode = barcodePattern(barcode);
      query.$and = [...(query.$and ?? []), { $or: [{ barcode: exactBarcode }, { alternateBarcodes: exactBarcode }] }];
    }

    if (search?.trim()) {
      const tokens = search.trim().split(/\s+/);
      const fieldsMatch = tokens.map(token => {
        const pattern = searchTokenPattern(token);
        const fallbackMatches = new RegExp(pattern, 'iu').test('SIN RUBRO');
        return { $or: [
          { name: { $regex: pattern, $options: 'i' } },
          { supplier: { $regex: pattern, $options: 'i' } },
          { category: { $regex: pattern, $options: 'i' } },
          ...(fallbackMatches ? [{ category: null }, { category: /^\s*$/ }] : []),
        ] };
      });
      const exactBarcode = barcodePattern(search);
      query.$and = [...(query.$and ?? []), { $or: [
        { barcode: exactBarcode }, { alternateBarcodes: exactBarcode }, { $and: fieldsMatch },
      ] }];
    }

    const itemsQuery = stock === 'low_stock' || stock === 'out_of_stock'
      ? Product.aggregate([
        { $match: query },
        { $addFields: { stockShortage: { $max: [{ $subtract: [{ $ifNull: ['$minimumStock', 0] }, '$stock'] }, 0] } } },
        { $sort: { stockShortage: -1, stock: 1, createdAt: -1, _id: -1 } },
        { $skip: skip },
        { $limit: limit },
        { $project: { stockShortage: 0 } },
      ])
      : Product.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit);
    const [items, total] = await Promise.all([
      itemsQuery,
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
    }).select('name barcode alternateBarcodes').session(session ?? null);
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
