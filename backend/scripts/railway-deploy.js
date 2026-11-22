#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const dotenv = require('dotenv');

const rootDir = process.cwd();
const envPath = path.join(rootDir, '.env');
const railwayConfigPath = path.join(process.env.HOME || '', '.railway', 'config.json');
const railwayBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'railway.cmd' : 'railway'
);

dotenv.config({ path: envPath });

const rawArgs = process.argv.slice(2);

function hasFlag(flag) {
  return rawArgs.includes(flag);
}

function getOption(name) {
  const index = rawArgs.indexOf(name);
  if (index === -1) return undefined;
  return rawArgs[index + 1];
}

function printHelp() {
  console.log(`
Usage:
  yarn deploy
  yarn deploy --project <project-id-or-name>
  yarn deploy --project-name <new-project-name>
  yarn deploy --service <service-name> --environment <environment-name>
  yarn deploy --dry-run

Flags:
  --project <value>        Link to an existing Railway project before deploying
  --project-name <value>   Create a new Railway project when this directory is not linked
  --service <value>        Link/deploy to a specific service
  --environment <value>    Link/deploy to a specific environment
  --workspace <value>      Workspace to use when linking or creating the project
  --message <value>        Deployment message for Railway
  --ci                     Use \`railway up --ci\`
  --detach                 Use \`railway up --detach\`
  --skip-build             Skip \`npm run typecheck\` and \`npm run build\`
  --skip-vars              Skip syncing variables from .env to Railway
  --dry-run                Print the actions without logging in or deploying
  --help                   Show this help

Notes:
  - If you are not logged in, the script starts \`railway login -b\`.
  - If the project has no service, the script creates one automatically.
  - The script skips \`PORT\` and forces \`NODE_ENV=production\`.
  - If \`CORS_ORIGIN\` only contains localhost origins, it is not pushed to Railway.
`);
}

if (hasFlag('--help')) {
  printHelp();
  process.exit(0);
}

function log(message) {
  console.log(`[deploy] ${message}`);
}

function fail(message, error) {
  console.error(`[deploy] ${message}`);
  if (error) {
    console.error(error);
  }
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    env: process.env,
    stdio: options.capture ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });

  if (!options.allowFailure && result.status !== 0) {
    const detail = options.capture
      ? (result.stderr || result.stdout || '').trim()
      : undefined;
    fail(`Command failed: ${command} ${args.join(' ')}`, detail);
  }

  return result;
}

function runRailway(args, options = {}) {
  if (!fs.existsSync(railwayBin)) {
    fail('Railway CLI is not installed locally. Run `npm install` or `yarn install` first.');
  }

  return run(railwayBin, args, options);
}

function getEnvFileValues() {
  if (!fs.existsSync(envPath)) {
    return {};
  }

  return dotenv.parse(fs.readFileSync(envPath));
}

function getRailwayConfig() {
  if (!fs.existsSync(railwayConfigPath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(railwayConfigPath, 'utf8'));
  } catch (_error) {
    return {};
  }
}

function isLocalOnlyCors(value) {
  const origins = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  return origins.length > 0 && origins.every((origin) => /localhost|127\.0\.0\.1/i.test(origin));
}

function collectRailwayVariables() {
  const envValues = getEnvFileValues();
  const variables = [['NODE_ENV', 'production']];
  const skipKeys = new Set([
    'PORT',
    'NODE_ENV',
    'RAILWAY_TOKEN',
    'RAILWAY_PROJECT',
    'RAILWAY_PROJECT_NAME',
    'RAILWAY_SERVICE',
    'RAILWAY_ENVIRONMENT',
    'RAILWAY_WORKSPACE',
    'RAILWAY_MONGODB_URI',
  ]);

  const resolvedMongoUri = envValues.RAILWAY_MONGODB_URI?.trim();

  for (const [key, rawValue] of Object.entries(envValues)) {
    const value = String(rawValue).trim();

    if (!value || skipKeys.has(key) || key.startsWith('ARCA_') || key.startsWith('AFIPSDK_')) {
      continue;
    }

    if (key === 'CORS_ORIGIN' && isLocalOnlyCors(value)) {
      log('Skipping CORS_ORIGIN because it only contains localhost origins.');
      continue;
    }

    variables.push([key, value]);
  }

  if (resolvedMongoUri) {
    const existingIndex = variables.findIndex(([key]) => key === 'MONGODB_URI');
    if (existingIndex >= 0) {
      variables[existingIndex] = ['MONGODB_URI', resolvedMongoUri];
    } else {
      variables.push(['MONGODB_URI', resolvedMongoUri]);
    }
  }

  return variables;
}

function ensureLoggedIn(dryRun) {
  if (dryRun) {
    log('Dry run: skipping Railway authentication check.');
    return;
  }

  const whoami = runRailway(['whoami'], { capture: true, allowFailure: true });
  if (whoami.status === 0) {
    log(`Authenticated in Railway as ${whoami.stdout.trim()}.`);
    return;
  }

  log('No Railway session found. Starting browserless login.');
  runRailway(['login', '-b']);
}

function getRailwayStatus() {
  const result = runRailway(['status', '--json'], { capture: true, allowFailure: true });
  if (result.status !== 0) {
    return null;
  }

  try {
    return JSON.parse(result.stdout);
  } catch (_error) {
    return {};
  }
}

function getServiceNames(status) {
  return (
    status?.services?.edges?.map((edge) => edge?.node?.name).filter(Boolean) || []
  );
}

function createService(serviceName) {
  log(`Creating Railway service: ${serviceName}`);
  runRailway(['add', '--service', serviceName]);
}

function ensureServiceLinked(options) {
  const status = getRailwayStatus();
  if (!status) {
    fail('Railway project status is unavailable after linking the project.');
  }

  const serviceNames = getServiceNames(status);
  const defaultServiceName = options.service || 'backend';

  if (!serviceNames.length) {
    createService(defaultServiceName);
    options.service = defaultServiceName;
    runRailway(['service', 'link', options.service]);
    return;
  }

  if (options.service) {
    if (!serviceNames.includes(options.service)) {
      createService(options.service);
    }
    runRailway(['service', 'link', options.service]);
    return;
  }

  if (serviceNames.length === 1) {
    options.service = serviceNames[0];
    log(`Using the only available Railway service: ${options.service}`);
    runRailway(['service', 'link', options.service]);
    return;
  }

  fail(
    `Multiple Railway services found (${serviceNames.join(', ')}). Re-run with --service <name>.`
  );
}

function ensureProjectLinked(options) {
  const status = getRailwayStatus();
  if (status) {
    log('Current directory is already linked to a Railway project.');
    return;
  }

  const linkArgs = ['link'];
  if (options.project) {
    log(`Linking to existing Railway project: ${options.project}`);
    linkArgs.push('--project', options.project);
    if (options.workspace) {
      linkArgs.push('--workspace', options.workspace);
    }
    if (options.service) {
      linkArgs.push('--service', options.service);
    }
    if (options.environment) {
      linkArgs.push('--environment', options.environment);
    }
    runRailway(linkArgs);
  } else {
    const initArgs = ['init', '--name', options.projectName];
    if (options.workspace) {
      initArgs.push('--workspace', options.workspace);
    }
    log(`Creating a new Railway project: ${options.projectName}`);
    runRailway(initArgs);

    if (options.service || options.environment) {
      const relinkArgs = ['link'];
      if (options.service) {
        relinkArgs.push('--service', options.service);
      }
      if (options.environment) {
        relinkArgs.push('--environment', options.environment);
      }
      runRailway(relinkArgs);
    }
  }

  if (!getRailwayStatus()) {
    fail('Railway project link could not be confirmed after setup.');
  }
}

function resolveLinkedResources(status, options) {
  const environments =
    status?.environments?.edges?.map((edge) => edge?.node).filter(Boolean) || [];
  const services =
    status?.services?.edges?.map((edge) => edge?.node).filter(Boolean) || [];

  const environment = options.environment
    ? environments.find(
        (item) => item.id === options.environment || item.name === options.environment
      )
    : environments[0];
  const service = options.service
    ? services.find((item) => item.id === options.service || item.name === options.service)
    : services[0];

  if (!environment) {
    fail('Could not resolve a Railway environment for variable sync.');
  }

  if (!service) {
    fail('Could not resolve a Railway service for variable sync.');
  }

  return {
    projectId: status.id,
    environmentId: environment.id,
    serviceId: service.id,
  };
}

async function syncVariablesViaApiFallback(options, variables) {
  const config = getRailwayConfig();
  const token = config?.user?.token;
  if (!token) {
    fail('Railway API fallback could not find a local auth token.');
  }

  const status = getRailwayStatus();
  if (!status?.id) {
    fail('Railway API fallback could not read the linked project status.');
  }

  const resources = resolveLinkedResources(status, options);
  const response = await fetch('https://backboard.railway.com/graphql/v2', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'user-agent': 'pos-milan-backend-deploy-script',
    },
    body: JSON.stringify({
      query: `
        mutation VariableCollectionUpsert(
          $projectId: String!
          $serviceId: String!
          $environmentId: String!
          $variables: EnvironmentVariables!
          $skipDeploys: Boolean
        ) {
          variableCollectionUpsert(
            input: {
              projectId: $projectId
              environmentId: $environmentId
              serviceId: $serviceId
              variables: $variables
              skipDeploys: $skipDeploys
            }
          )
        }
      `,
      variables: {
        ...resources,
        variables: Object.fromEntries(variables),
        skipDeploys: true,
      },
    }),
    signal: AbortSignal.timeout(90000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.errors?.length) {
    fail(
      'Railway API fallback failed while syncing variables.',
      JSON.stringify(payload?.errors || payload || { status: response.status }, null, 2)
    );
  }

  log('Variables synced through Railway API fallback.');
}

async function syncVariables(options) {
  if (options.skipVars) {
    log('Skipping variable sync.');
    return;
  }

  const variables = collectRailwayVariables();
  if (!variables.length) {
    log('No variables to sync from .env.');
    return;
  }

  const args = ['variable', 'set'];
  if (options.service) {
    args.push('--service', options.service);
  }
  if (options.environment) {
    args.push('--environment', options.environment);
  }
  args.push('--skip-deploys');
  for (const [key, value] of variables) {
    args.push(`${key}=${value}`);
  }

  log(`Syncing ${variables.length} variable(s) to Railway.`);
  const result = runRailway(args, { capture: true, allowFailure: true });
  if (result.status === 0) {
    log('Variables synced through Railway CLI.');
    return;
  }

  const failureOutput = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (/Failed to fetch|timed out|operation timed out/i.test(failureOutput)) {
    log('Railway CLI timed out while syncing variables. Retrying through Railway API.');
    await syncVariablesViaApiFallback(options, variables);
    return;
  }

  fail(
    `Command failed: ${railwayBin} ${args.join(' ')}`,
    failureOutput.trim()
  );
}

function runBuild(options) {
  if (options.skipBuild) {
    log('Skipping local typecheck/build.');
    return;
  }

  log('Running local typecheck.');
  run('npm', ['run', 'typecheck']);
  log('Running local build.');
  run('npm', ['run', 'build']);
}

function deploy(options) {
  const args = ['up'];
  if (options.service) {
    args.push('--service', options.service);
  }
  if (options.environment) {
    args.push('--environment', options.environment);
  }
  if (options.ci) {
    args.push('--ci');
  }
  if (options.detach) {
    args.push('--detach');
  }
  if (options.message) {
    args.push('--message', options.message);
  }

  log('Starting Railway deployment.');
  runRailway(args);
}

const options = {
  project: getOption('--project') || process.env.RAILWAY_PROJECT,
  projectName:
    getOption('--project-name') ||
    process.env.RAILWAY_PROJECT_NAME ||
    'pos-milan-backend',
  service: getOption('--service') || process.env.RAILWAY_SERVICE,
  environment: getOption('--environment') || process.env.RAILWAY_ENVIRONMENT,
  workspace: getOption('--workspace') || process.env.RAILWAY_WORKSPACE,
  message:
    getOption('--message') ||
    `Deploy from local CLI at ${new Date().toISOString()}`,
  ci: hasFlag('--ci'),
  detach: hasFlag('--detach'),
  skipBuild: hasFlag('--skip-build'),
  skipVars: hasFlag('--skip-vars'),
  dryRun: hasFlag('--dry-run'),
};

async function main() {
  if (options.dryRun) {
    const variables = collectRailwayVariables();
    log('Dry run summary:');
    log(`Project: ${options.project || '(create new project)'}`);
    log(`Project name on create: ${options.projectName}`);
    log(`Service: ${options.service || '(linked default)'}`);
    log(`Environment: ${options.environment || '(linked default)'}`);
    log(`Variables to sync: ${variables.map(([key]) => key).join(', ') || '(none)'}`);
    log(`Build before deploy: ${options.skipBuild ? 'no' : 'yes'}`);
    log(`Deploy mode: ${options.ci ? 'ci' : options.detach ? 'detach' : 'attached'}`);
    process.exit(0);
  }

  ensureLoggedIn(options.dryRun);
  ensureProjectLinked(options);
  ensureServiceLinked(options);
  await syncVariables(options);
  runBuild(options);
  deploy(options);
}

main().catch((error) => {
  fail('Deployment script crashed unexpectedly.', error instanceof Error ? error.stack : error);
});
