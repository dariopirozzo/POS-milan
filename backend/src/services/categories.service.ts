import mongoose, { ClientSession } from 'mongoose';
import { Category } from '../models/Category';
import { Product } from '../models/Product';
import { AppError } from '../utils/appError';

function categoryName(value: string) {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 100) throw new AppError('Ingresá un nombre de categoría de hasta 100 caracteres', 400);
  return name;
}

function handleCategoryError(error: unknown): never {
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    throw new AppError('Ya existe una categoría con ese nombre', 409);
  }
  throw error;
}

// Serializes product assignment with category renames and deactivation.
export async function validateProductCategory(
  businessId: string,
  value: string,
  session: ClientSession,
  currentName?: string
) {
  const name = value.trim();
  const category = await Category.findOneAndUpdate({
    businessId,
    name,
    ...(name !== currentName?.trim() && { active: true }),
  }, { $inc: { __v: 1 } }, { new: true, session });
  if (!category) throw new AppError('Seleccioná una categoría vigente del catálogo', 400);
  return category.name;
}

export async function createCategory(businessId: string, name: string) {
  try {
    return await Category.create({ businessId, name: categoryName(name), active: true });
  } catch (error) {
    return handleCategoryError(error);
  }
}

export async function updateCategory(businessId: string, id: string, input: { name?: string; active?: boolean }) {
  try {
    return await mongoose.connection.transaction(async (session) => {
      const current = await Category.findOne({ _id: id, businessId }).session(session);
      if (!current) throw new AppError('Categoría no encontrada', 404);
      const name = input.name === undefined ? current.name : categoryName(input.name);
      const updated = await Category.findOneAndUpdate({ _id: id, businessId }, {
        $set: { name, active: input.active ?? current.active },
        $inc: { __v: 1 },
      }, { new: true, session });
      if (name !== current.name) {
        await Product.updateMany({ businessId, category: current.name }, { $set: { category: name } }, { session });
      }
      return updated;
    });
  } catch (error) {
    return handleCategoryError(error);
  }
}
