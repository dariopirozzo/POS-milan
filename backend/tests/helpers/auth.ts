import { Types } from 'mongoose';
import { User, type IUserRole } from '../../src/models/User';
import { startSession } from '../../src/services/sessions.service';

export async function accountToken(businessId: string | Types.ObjectId, role: IUserRole = 'admin') {
  const id = new Types.ObjectId();
  const email = `${id}@test.invalid`;
  await User.create({ _id: id, businessId, role, name: 'Operador de prueba', email, password: 'unused' });
  return startSession({ userId: String(id), businessId: String(businessId), role, email });
}
