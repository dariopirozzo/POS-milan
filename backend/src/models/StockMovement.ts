import { Schema, model, Document, Types } from 'mongoose';

export type StockMovementType = 'IN' | 'OUT';
export type StockMovementReason = 'SALE' | 'PURCHASE' | 'ADJUSTMENT';

export interface IStockMovement extends Document {
  productId: Types.ObjectId;
  productCode?: string;
  originalMovementId?: number;
  warehouseNumber?: number;
  businessId: Types.ObjectId;
  type: StockMovementType;
  quantity: number;
  reason: StockMovementReason;
  createdAt: Date;
  updatedAt: Date;
}

const stockMovementSchema = new Schema<IStockMovement>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required() { return !this.productCode; }, index: true },
    productCode: { type: String, trim: true },
    originalMovementId: Number,
    warehouseNumber: Number,
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    type: { type: String, enum: ['IN', 'OUT'], required: true },
    quantity: { type: Number, required: true, validate: (quantity: number) => Number.isFinite(quantity) && quantity > 0 },
    reason: { type: String, enum: ['SALE', 'PURCHASE', 'ADJUSTMENT'], required: true },
  },
  {
    timestamps: true,
  }
);

stockMovementSchema.index({ businessId: 1, createdAt: -1 });

export const StockMovement = model<IStockMovement>('StockMovement', stockMovementSchema);
