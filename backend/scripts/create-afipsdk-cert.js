#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const dotenv = require('dotenv');

const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const secretsDir = path.join(rootDir, '.secrets', 'afipsdk');
const rawArgs = process.argv.slice(2);
const isProduction = rawArgs.includes('--production');
const automation = isProduction ? 'create-cert-prod' : 'create-cert-dev';
const environmentName = isProduction ? 'production' : 'development';

dotenv.config({ path: envPath });

function parseEnvFile() {
  if (!fs.existsSync(envPath)) {
    return {};
  }

  return dotenv.parse(fs.readFileSync(envPath));
}

function getOption(name) {
  const index = rawArgs.indexOf(name);

  if (index === -1) {
    return null;
  }

  return rawArgs[index + 1] ?? null;
}

function formatEnvValue(value) {
  const normalized = String(value ?? '');

  if (/^[A-Za-z0-9_./:@-]+$/.test(normalized)) {
    return normalized;
  }

  return JSON.stringify(normalized);
}

function writeEnvValues(nextValues) {
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const lines = existing.split(/\r?\n/);
  const remaining = new Map(Object.entries(nextValues));
  const nextLines = lines.map((line) => {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);

    if (!match || !remaining.has(match[1])) {
      return line;
    }

    const key = match[1];
    const value = remaining.get(key);
    remaining.delete(key);
    return `${key}=${formatEnvValue(value)}`;
  });

  for (const [key, value] of remaining) {
    nextLines.push(`${key}=${formatEnvValue(value)}`);
  }

  fs.writeFileSync(envPath, `${nextLines.filter((line, index) => line || index < nextLines.length - 1).join('\n')}\n`);
}

async function askForMissingConfig(currentEnv) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const cuit = getOption('--cuit') || currentEnv.AFIPSDK_CUIT || await rl.question('CUIT para facturar: ');
    const username = getOption('--username') || currentEnv.AFIPSDK_ARCA_USERNAME || await rl.question('CUIT usuario ARCA: ');
    const password = getOption('--password') || currentEnv.AFIPSDK_ARCA_PASSWORD || await rl.question('Clave fiscal ARCA: ');
    const alias = getOption('--alias') || currentEnv.AFIPSDK_CERT_ALIAS || await rl.question('Alias del certificado [Milan]: ');

    return {
      cuit: cuit.replace(/\D/g, ''),
      username: username.replace(/\D/g, ''),
      password,
      alias: alias.trim() || 'Milan',
    };
  } finally {
    rl.close();
  }
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const detail = payload?.message || payload?.error || JSON.stringify(payload) || response.statusText;
    throw new Error(`AFIP SDK API ${response.status}: ${detail}`);
  }

  return payload;
}

async function waitForAutomation(id, accessToken) {
  const url = `https://app.afipsdk.com/api/v1/automations/${id}`;

  for (let attempt = 1; attempt <= 36; attempt += 1) {
    const result = await requestJson(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (result.status !== 'in_process') {
      return result;
    }

    await new Promise((resolve) => setTimeout(resolve, 5000));
  }

  throw new Error('La automatización sigue en proceso después de 3 minutos.');
}

async function main() {
  const currentEnv = parseEnvFile();
  const accessToken = currentEnv.AFIPSDK_ACCESS_TOKEN || process.env.AFIPSDK_ACCESS_TOKEN;

  if (!accessToken) {
    throw new Error('Falta AFIPSDK_ACCESS_TOKEN en .env.');
  }

  const params = await askForMissingConfig(currentEnv);
  const started = await requestJson('https://app.afipsdk.com/api/v1/automations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      automation,
      params,
    }),
  });
  const result = started.status === 'in_process'
    ? await waitForAutomation(started.id, accessToken)
    : started;

  if (result.status !== 'complete' || !result.data?.cert || !result.data?.key) {
    throw new Error(`No se pudo generar el certificado: ${JSON.stringify(result)}`);
  }

  fs.mkdirSync(secretsDir, { recursive: true, mode: 0o700 });
  const certPath = path.join(secretsDir, `${environmentName}-cert.pem`);
  const keyPath = path.join(secretsDir, `${environmentName}-key.pem`);

  fs.writeFileSync(certPath, result.data.cert.replace(/\r\n/g, '\n').trim() + '\n', { mode: 0o600 });
  fs.writeFileSync(keyPath, result.data.key.replace(/\r\n/g, '\n').trim() + '\n', { mode: 0o600 });

  writeEnvValues({
    AFIPSDK_CUIT: params.cuit,
    AFIPSDK_ARCA_USERNAME: params.username,
    AFIPSDK_ARCA_PASSWORD: params.password,
    AFIPSDK_CERT_ALIAS: params.alias,
    AFIPSDK_CERT_PATH: certPath,
    AFIPSDK_KEY_PATH: keyPath,
    AFIPSDK_PRODUCTION: isProduction ? 'true' : 'false',
  });

  console.log(`Certificado ${environmentName} generado y .env actualizado.`);
  console.log(`Certificado: ${certPath}`);
  console.log(`Clave privada: ${keyPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
