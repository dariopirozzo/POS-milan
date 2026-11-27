const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const { createRequire } = require('node:module');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const root = path.resolve(__dirname, '..');
const backendRequire = createRequire(path.join(root, 'backend/package.json'));
const dotenv = backendRequire('dotenv');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = [];
let stopping = false;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  const running = children.filter(
    (child) =>
      child.pid && child.exitCode === null && child.signalCode === null,
  );
  const exited = running.map(
    (child) => new Promise((resolve) => child.once('exit', resolve)),
  );
  const signal = (child, name) => {
    try {
      if (process.platform === 'win32') child.kill(name);
      else process.kill(-child.pid, name);
    } catch (error) {
      if (error.code !== 'ESRCH') console.error(error.message);
    }
  };
  for (const child of running) signal(child, 'SIGTERM');
  await Promise.race([Promise.all(exited), delay(3000)]);
  for (const child of running) {
    if (child.exitCode === null && child.signalCode === null)
      signal(child, 'SIGKILL');
  }
  process.exit(code);
}

function fail(message) {
  if (stopping) return;
  console.error(message);
  void stop(1);
}

function launch(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: root,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'inherit', 'inherit'],
    ...options,
  });
  children.push(child);
  child.once('error', (error) =>
    fail(`No se pudo iniciar ${command}: ${error.message}`),
  );
  return child;
}

function requireFreePort(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error) =>
      reject(
        new Error(
          `El puerto ${port} está ocupado o no está disponible (${error.code}). Detené el desarrollo anterior antes de ejecutar dev:tunnel.`,
        ),
      ),
    );
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}

function openTunnel() {
  const args = [
    'http',
    'http://127.0.0.1:3002',
    '--inspect=false',
    '--log=stdout',
    '--log-format=json',
  ];
  if (process.env.NGROK_URL)
    args.push('--url', new URL(process.env.NGROK_URL).origin);
  const child = launch('ngrok', args, { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        reject(
          new Error(
            'Ngrok no publicó una URL en 30 segundos. Revisá su conexión y autenticación.',
          ),
        ),
      30000,
    );
    const lines = readline.createInterface({ input: child.stdout });
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      if (!stopping)
        fail(`Ngrok terminó (código ${code}). Revisá los mensajes de ngrok.`);
    });
    lines.on('line', (line) => {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        return;
      }
      if (
        record.lvl === 'eror' ||
        record.lvl === 'error' ||
        record.lvl === 'crit'
      ) {
        console.error(`ngrok: ${record.msg || ''} ${record.err || ''}`);
      }
      if (
        record.msg === 'started tunnel' &&
        record.url?.startsWith('https://')
      ) {
        clearTimeout(timeout);
        resolve(new URL(record.url).origin);
      }
    });
  });
}

async function waitFor(url, validate) {
  for (let attempt = 0; attempt < 90; attempt++) {
    if (stopping) throw new Error('Arranque cancelado');
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(2000),
        headers: { 'ngrok-skip-browser-warning': 'true' },
      });
      if (response.ok && (await validate(response))) return;
    } catch {
      // The services are still starting.
    }
    await delay(500);
  }
  throw new Error(`El servicio no quedó listo: ${url}`);
}

async function main() {
  await Promise.all([requireFreePort(3002), requireFreePort(4001)]);
  const database = launch(npm, ['run', 'db:start']);
  await new Promise((resolve, reject) => {
    database.once('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error('No se pudo preparar MongoDB local')),
    );
  });
  if (stopping) return;
  const origin = await openTunnel();
  let backendEnv = {};
  try {
    backendEnv = dotenv.parse(readFileSync(path.join(root, 'backend/.env')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const corsOrigins = new Set([
    ...(process.env.CORS_ORIGIN ?? backendEnv.CORS_ORIGIN ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    'http://localhost:3002',
    'http://127.0.0.1:3002',
    origin,
  ]);
  const stack = launch(npm, ['--prefix', 'frontend', 'run', 'dev:stack'], {
    env: {
      ...process.env,
      PORT: '4001',
      HOST: '127.0.0.1',
      NEXT_PUBLIC_API_URL: '/api',
      NEXT_PUBLIC_WS_URL: '',
      LOCAL_API_PROXY_TARGET: 'http://127.0.0.1:4001',
      LOCAL_TUNNEL_ORIGIN: origin,
      CORS_ORIGIN: [...corsOrigins].join(','),
    },
  });
  stack.once('exit', (code) => {
    if (!stopping) fail(`El entorno local terminó (código ${code}).`);
  });
  await waitFor(
    'http://127.0.0.1:4001/health',
    async (response) => (await response.json()).status === 'ok',
  );
  await waitFor(
    'http://127.0.0.1:3002/api/health',
    async (response) => (await response.json()).status === 'ok',
  );
  await waitFor('http://127.0.0.1:3002/login', async () => true);
  await waitFor(
    `${origin}/api/health`,
    async (response) => (await response.json()).status === 'ok',
  );
  await waitFor(`${origin}/login`, async (response) =>
    (await response.text()).includes('Milan'),
  );
  console.log(
    `\nPOS listo: ${origin}\nBackend por el túnel: ${origin}/api/health\nCtrl+C detiene el túnel, frontend y backend.\n`,
  );
}

process.once('SIGINT', () => void stop(0));
process.once('SIGTERM', () => void stop(0));
main().catch((error) => fail(error.message));
