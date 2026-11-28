import {
  AccessTicket,
  Arca,
  type ILoginCredentials,
  type ITicketStoragePort,
} from '@arcasdk/core';
import { createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connection } from 'mongoose';
import { AppError } from '../utils/appError';
import { decryptString, encryptString } from '../utils/crypto';
import type { IBusiness } from '../models/Business';

function readPem(name: 'ARCA_CERT' | 'ARCA_KEY') {
  const inline = process.env[name]?.trim();
  if (inline) return inline.replace(/\\n/g, '\n');

  const path = process.env[`${name}_PATH`]?.trim();
  if (path) {
    try {
      return readFileSync(path, 'utf8').trim();
    } catch {
      throw new AppError(`No se pudo leer ${name}_PATH`, 503);
    }
  }

  throw new AppError(`Falta configurar ${name} o ${name}_PATH`, 503);
}

function ticketStorage(identity: string): ITicketStoragePort {
  const collection = () => connection.collection<{ _id: string; encrypted: string }>('arca_access_tickets');

  return {
    async get(service) {
      const row = await collection().findOne({ _id: `${identity}:${service}` });
      return row
        ? AccessTicket.create(JSON.parse(decryptString(row.encrypted)) as ILoginCredentials)
        : null;
    },
    async save(ticket, service) {
      await collection().updateOne(
        { _id: `${identity}:${service}` },
        { $set: { encrypted: encryptString(JSON.stringify(ticket.toLoginCredentials())) } },
        { upsert: true },
      );
    },
    async delete(service) {
      await collection().deleteOne({ _id: `${identity}:${service}` });
    },
  };
}

async function withWsaaTicket<T>(
  identity: string,
  storage: ITicketStoragePort,
  request: () => Promise<T>,
): Promise<T> {
  const service = 'wsfe';
  const ticket = await storage.get(service);
  if (ticket && !ticket.isExpired()) return request();

  const locks = connection.collection<{ _id: string; owner: string; expiresAt: Date }>('arca_ticket_locks');
  const id = `${identity}:${service}`;
  const owner = randomUUID();
  const now = new Date();
  try {
    await locks.updateOne(
      { _id: id, expiresAt: { $lte: now } },
      { $set: { owner, expiresAt: new Date(now.getTime() + 120_000) } },
      { upsert: true },
    );
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 11000) {
      throw new AppError('Se está renovando el acceso a ARCA. Volvé a intentar.', 503);
    }
    throw error;
  }

  try {
    return await request();
  } finally {
    await locks.deleteOne({ _id: id, owner }).catch(() => undefined);
  }
}

let cached: { identity: string; client: Arca; storage: ITicketStoragePort } | undefined;

export function getArcaEnvironment() {
  const environment = process.env.ARCA_ENVIRONMENT?.trim() || 'homologation';
  if (environment !== 'homologation' && environment !== 'production') {
    throw new AppError('ARCA_ENVIRONMENT debe ser homologation o production', 503);
  }

  return environment;
}

export type ArcaSalesOrigin = 'pos' | 'customers';

export function getArcaSalesPoints() {
  const points = {
    pos: Number(process.env.ARCA_POS_NUMBER?.trim() || '7'),
    customers: Number(process.env.ARCA_CUSTOMERS_POS_NUMBER?.trim() || '12'),
  };
  for (const [variable, point] of [
    ['ARCA_POS_NUMBER', points.pos],
    ['ARCA_CUSTOMERS_POS_NUMBER', points.customers],
  ] as const) {
    if (!Number.isInteger(point) || point < 1 || point > 99998) {
      throw new AppError(`Configurá un punto de venta válido en ${variable}`, 503);
    }
  }
  if (points.pos === points.customers) {
    throw new AppError('Caja y Clientes deben tener distintos puntos de venta de ARCA', 503);
  }
  return points;
}

export function getArcaConnection(business: Pick<IBusiness, 'arcaCuil'>) {
  const environment = getArcaEnvironment();
  const production = environment === 'production';
  const configuredCuit = process.env.ARCA_CUIT?.trim().replace(/-/g, '');
  if (!configuredCuit || !/^\d{11}$/.test(configuredCuit)) {
    throw new AppError('Configurá el CUIT emisor en ARCA_CUIT', 503);
  }
  if (production && business.arcaCuil?.replace(/-/g, '') !== configuredCuit) {
    throw new AppError('El CUIT de la tienda debe coincidir con el CUIT emisor de producción', 503);
  }
  const cuit = Number(configuredCuit);

  const cert = readPem('ARCA_CERT');
  const key = readPem('ARCA_KEY');
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(cert);
    if (!certificate.checkPrivateKey(createPrivateKey(key))) {
      throw new Error('Mismatched key');
    }
  } catch {
    throw new AppError('El certificado y la clave privada de ARCA deben ser un par PEM válido', 503);
  }
  const expiration = new Date(certificate.validTo);
  if (Date.now() >= expiration.getTime() || Date.now() < new Date(certificate.validFrom).getTime()) {
    throw new AppError('El certificado de ARCA está fuera de su período de vigencia', 503);
  }

  const useHttpsAgent = process.env.ARCA_USE_HTTPS_AGENT === 'true';
  const identity = `${environment}:${cuit}:${certificate.fingerprint256}`;
  const cacheKey = `${identity}:${useHttpsAgent}`;
  if (cached?.identity !== cacheKey) {
    const storage = ticketStorage(identity);
    cached = {
      identity: cacheKey,
      client: new Arca({ cuit, cert, key, production, useHttpsAgent, ticketStorage: storage }),
      storage,
    };
  }
  const { client, storage } = cached;
  return {
    client, environment, cuit,
    issuerName: process.env.ARCA_ISSUER_NAME?.trim() || null,
    certificateExpiresAt: expiration.toISOString(),
    authenticated: <T>(request: () => Promise<T>) => withWsaaTicket(identity, storage, request),
  };
}
