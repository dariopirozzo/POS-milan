import { Schema, model, Document, Types } from 'mongoose';

export type StockMovementType = 'IN' | 'OUT';
export type StockMovementReason = 'SALE' | 'PURCHASE' | 'ADJUSTMENT';

export interface IStockMovement extends Document {
  productId: Types.ObjectId;
  businessId: Types.ObjectId;
  type: StockMovementType;
  quantity: number;
  reason: StockMovementReason;
  createdAt: Date;
  updatedAt: Date;
}

const stockMovementSchema = new Schema<IStockMovement>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    type: { type: String, enum: ['IN', 'OUT'], required: true },
    quantity: { type: Number, required: true, min: 1 },
    reason: { type: String, enum: ['SALE', 'PURCHASE', 'ADJUSTMENT'], required: true },
  },
  {
    timestamps: true,
  }
);

stockMovementSchema.index({ businessId: 1, createdAt: -1 });

export const StockMovement = model<IStockMovement>('StockMovement', stockMovementSchema);
