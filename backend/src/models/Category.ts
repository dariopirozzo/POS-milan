import { Schema, model } from 'mongoose';

const categorySchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
  dsiId: { type: Number },
  code: { type: String },
  name: { type: String, required: true, trim: true },
  active: { type: Boolean, required: true, default: true },
}, { timestamps: true });

categorySchema.index({ businessId: 1, dsiId: 1 }, {
  name: 'category_dsi_source',
  unique: true,
  partialFilterExpression: { dsiId: { $type: 'number' } },
});
categorySchema.index({ businessId: 1, name: 1 }, {
  unique: true,
  collation: { locale: 'es', strength: 2 },
});

export const Category = model('Category', categorySchema);
