import crypto from 'crypto';
import { AppError } from './appError';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getEncryptionKey() {
  const secret = process.env.CONFIG_ENCRYPTION_KEY || process.env.JWT_SECRET;

  if (!secret) {
    throw new AppError('Falta CONFIG_ENCRYPTION_KEY o JWT_SECRET', 500);
  }

  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptString(value: string) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptString(payload: string) {
  const [ivRaw, tagRaw, encryptedRaw] = payload.split('.');

  if (!ivRaw || !tagRaw || !encryptedRaw) {
    throw new AppError('Payload cifrado inválido', 400);
  }

  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getEncryptionKey(),
    Buffer.from(ivRaw, 'base64url')
  );

  decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedRaw, 'base64url')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}
