#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const rawArgs = process.argv.slice(2);
const isProduction = rawArgs.includes('--production');
const automation = isProduction ? 'auth-web-service-prod' : 'auth-web-service-dev';

dotenv.config({ path: envPath });

function getOption(name) {
  const index = rawArgs.indexOf(name);

  if (index === -1) {
    return null;
  }

  return rawArgs[index + 1] ?? null;
}

function parseEnvFile() {
  if (!fs.existsSync(envPath)) {
    return {};
  }

  return dotenv.parse(fs.readFileSync(envPath));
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
  const cuit = (getOption('--cuit') || currentEnv.AFIPSDK_CUIT || '').replace(/\D/g, '');
  const username = (getOption('--username') || currentEnv.AFIPSDK_ARCA_USERNAME || '').replace(/\D/g, '');
  const password = getOption('--password') || currentEnv.AFIPSDK_ARCA_PASSWORD;
  const alias = getOption('--alias') || currentEnv.AFIPSDK_CERT_ALIAS || 'Milan';
  const service = getOption('--service') || 'wsfe';

  if (!accessToken) throw new Error('Falta AFIPSDK_ACCESS_TOKEN en .env.');
  if (!cuit) throw new Error('Falta AFIPSDK_CUIT en .env.');
  if (!username) throw new Error('Falta AFIPSDK_ARCA_USERNAME en .env.');
  if (!password) throw new Error('Falta AFIPSDK_ARCA_PASSWORD en .env.');

  const started = await requestJson('https://app.afipsdk.com/api/v1/automations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      automation,
      params: {
        cuit,
        username,
        password,
        alias,
        service,
      },
    }),
  });
  const result = started.status === 'in_process'
    ? await waitForAutomation(started.id, accessToken)
    : started;

  if (result.status !== 'complete') {
    throw new Error(`No se pudo autorizar ${service}: ${JSON.stringify(result)}`);
  }

  console.log(`Web service ${service} autorizado (${automation}).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
