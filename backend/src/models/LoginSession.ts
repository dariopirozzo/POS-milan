import { Schema, model } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  sid: { type: String, unique: true, sparse: true },
  browserKey: { type: String, ref: 'BrowserLabel' },
  businessId: { type: Schema.Types.ObjectId, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
  role: { type: String, required: true },
  accessVersion: { type: Number, default: 0 },
  device: { type: String, required: true },
  section: { type: String, default: '' },
  connectedAt: { type: Date, default: Date.now },
  lastSeen: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, expires: 0 },
});

// Sessions created before browser tracking used the UUID as the document id.
export function sessionFilter(sid: string) {
  return { $or: [{ sid }, { _id: sid, sid: { $exists: false } }] };
}

export const BrowserLabel = model('BrowserLabel', new Schema({
  _id: { type: String, required: true },
  businessId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 40 },
}));

export const LoginSession = model('LoginSession', schema);
