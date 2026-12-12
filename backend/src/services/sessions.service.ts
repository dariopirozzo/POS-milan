import { createHash, randomUUID } from 'node:crypto';
import { LoginSession } from '../models/LoginSession';
import { generateToken, verifyToken, type JwtPayload } from '../utils/jwt';

function describeDevice(agent: string) {
  const os = /iPad/i.test(agent) ? 'iPad' : /iPhone/i.test(agent) ? 'iPhone'
    : /Android/i.test(agent) ? 'Android' : /Windows/i.test(agent) ? 'Windows'
    : /Macintosh/i.test(agent) ? 'macOS' : /CrOS/i.test(agent) ? 'ChromeOS'
    : /Linux/i.test(agent) ? 'Linux' : 'Sistema desconocido';
  const browser = /Edg/i.test(agent) ? 'Edge' : /OPR/.test(agent) ? 'Opera'
    : /Firefox|FxiOS/.test(agent) ? 'Firefox' : /Chrome|CriOS/.test(agent) ? 'Chrome'
    : /Safari/.test(agent) ? 'Safari' : 'Navegador desconocido';
  return browser + ' · ' + os;
}

export async function startSession(user: Omit<JwtPayload, 'sid'>, agent = '', accessVersion = 0, browserId?: string) {
  const sid = randomUUID();
  const token = generateToken({ ...user, sid });
  const { exp } = verifyToken(token);
  const now = new Date();
  const fields = {
    accessVersion, userId: user.userId, businessId: user.businessId, role: user.role,
    device: describeDevice(agent), expiresAt: new Date(exp * 1000),
    connectedAt: now, lastSeen: now, section: '',
  };
  if (browserId) {
    const browserKey = createHash('sha256').update(user.businessId + ':' + browserId).digest('hex');
    // One atomic slot per user and browser. Only the rotating sid is valid for
    // authentication, presence and logout, even when two logins race.
    await LoginSession.updateOne(
      { _id: user.userId + ':' + browserKey },
      { $set: { ...fields, browserKey, sid } },
      { upsert: true },
    );
  } else {
    await LoginSession.create({ _id: sid, ...fields });
  }
  return token;
}
