// What a `firebase deploy --only functions` from regroup/ uploads and refuses.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG_SOURCES, parseEnvText } from '../scripts/writeFunctionsEnv';

const REGROUP_DIR = path.resolve(__dirname, '../../..');

describe('regroup/firebase.json functions upload', () => {
  const functionsConfig = JSON.parse(
    fs.readFileSync(path.join(REGROUP_DIR, 'firebase.json'), 'utf8'),
  ).functions;
  const ignore: string[] =
    (Array.isArray(functionsConfig) ? functionsConfig[0] : functionsConfig).ignore ?? [];

  // Without an ignore list the CLI skips only node_modules and .git, so a deploy from a
  // worktree with functions/.secret.local (regroup/CLAUDE.md says to copy it in) uploads it.
  // Untracked Claude Code session files (.claude/) and test coverage output
  // sit in functions/ in a working checkout and must not ship with the source.
  it.each([
    '*.local',
    'service-key.json',
    'node_modules',
    '.git',
    '.claude',
    '**/.claude',
    'coverage',
  ])('never uploads %s', (pattern) => {
    expect(ignore).toContain(pattern);
  });

  it('still uploads the per-project .env files the deploy reads', () => {
    expect(ignore.some((p) => /\.env/.test(p))).toBe(false);
  });
});

describe('preflight-billing with no deploy config', () => {
  // No functions/.env.<project> exists for this project id, so the deploy would ship no config.
  const run = (extraArgs: string[] = []) =>
    spawnSync('node', [path.join(REGROUP_DIR, 'scripts/preflight-billing.js'), ...extraArgs], {
      env: { ...process.env, GCLOUD_PROJECT: 'regroup-no-config-test', FIREBASE_PROJECT: '' },
      encoding: 'utf8',
      timeout: 30000,
    });

  it('refuses the deploy instead of warning, and says how to write the config', () => {
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toMatch(/no deploy config/i);
    expect(r.stderr + r.stdout).toMatch(/run env:write -- --project phoenix-cleanhouse/);
  });
});

describe('emulator-only firebase configs', () => {
  // They name no project and skip firebase.json's preflights: `firebase deploy
  // --config <one>` would ship functions and rules to the .firebaserc default,
  // production. Every deployable resource in them must refuse.
  const refuse = path.join(REGROUP_DIR, 'scripts/refuse-emulator-deploy.js');

  it.each(['firebase.e2e.json', 'firebase.portal.json', 'firebase.payments.json'])(
    '%s refuses a deploy of every resource it declares',
    (name) => {
      const config = JSON.parse(fs.readFileSync(path.join(REGROUP_DIR, name), 'utf8'));
      const functions = Array.isArray(config.functions) ? config.functions : [config.functions];
      const resources = [...functions, config.firestore, config.storage].filter(Boolean);
      expect(resources.length).toBe(functions.length + 2);
      for (const resource of resources) {
        expect(resource.predeploy).toEqual([
          `node "$PROJECT_DIR/scripts/refuse-emulator-deploy.js" ${name}`,
        ]);
      }
      const r = spawnSync('node', [refuse, name], { encoding: 'utf8', timeout: 30000 });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(
        new RegExp(`${name.replace(/\./g, '\\.')} is for the emulators only`),
      );
    },
  );
});

describe('preflight-billing against the committed production config', () => {
  const modulePath = path.join(REGROUP_DIR, 'scripts/committed-deploy-config.js');
  const committed = require(modulePath);
  const source = parseEnvText(
    fs.readFileSync(path.join(REGROUP_DIR, 'scripts/stripe-prices.env'), 'utf8'),
  );

  // Runs the preflight's refusal in a child, since it exits the process. The
  // child's parser answers only for the committed source's path, with that file
  // parsed as env:write parses it, so the test also pins which file is read.
  const sourcePath = path.join(REGROUP_DIR, 'scripts/stripe-prices.env');
  const check = (projectId: string, deployedEnv: Record<string, string>) =>
    spawnSync(
      'node',
      [
        '-e',
        `const { refuseStaleDeployConfig } = require(${JSON.stringify(modulePath)});
         const parse = (f) => (f === ${JSON.stringify(sourcePath)} ? JSON.parse(process.argv[3]) : {});
         refuseStaleDeployConfig({ projectId: process.argv[1], regroupDir: ${JSON.stringify(REGROUP_DIR)},
           deployedEnv: JSON.parse(process.argv[2]), parseEnvFile: parse });`,
        projectId,
        JSON.stringify(deployedEnv),
        JSON.stringify(source),
      ],
      { encoding: 'utf8', timeout: 30000 },
    );

  it('names the same projects as env:write', () => {
    expect(committed.COMMITTED_SOURCES).toEqual(CONFIG_SOURCES);
  });

  it('commits billing as on for production', () => {
    expect(source.TIER_BILLING_ENABLED).toBe('true');
  });

  it('refuses a production config that dropped TIER_BILLING_ENABLED, instead of only warning', () => {
    const { TIER_BILLING_ENABLED: _dropped, ...stale } = source;
    const r = check('phoenix-cleanhouse', stale);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/differs from scripts\/stripe-prices\.env in: TIER_BILLING_ENABLED/);
    expect(r.stderr).toMatch(/env:write -- --project phoenix-cleanhouse/);
  });

  it('refuses a production config with a changed price ID', () => {
    const r = check('phoenix-cleanhouse', { ...source, STRIPE_PRICE_TRAD_STARTER: 'price_stale' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/in: STRIPE_PRICE_TRAD_STARTER\./);
  });

  it('allows a production config that matches the committed source', () => {
    expect(check('phoenix-cleanhouse', { ...source }).status).toBe(0);
  });

  it('leaves projects without a committed source to the other checks', () => {
    expect(check('regroup-e2e', {}).status).toBe(0);
  });

  it('runs in preflight-billing before the Secret Manager lookup', () => {
    const preflight = fs.readFileSync(
      path.join(REGROUP_DIR, 'scripts/preflight-billing.js'),
      'utf8',
    );
    const main = preflight.slice(preflight.indexOf('function main()'));
    expect(preflight).toMatch(/require\('\.\/committed-deploy-config'\)/);
    expect(main.indexOf('refuseStaleDeployConfig(')).toBeGreaterThan(-1);
    expect(main.indexOf('refuseStaleDeployConfig(')).toBeLessThan(main.indexOf('checkSecret('));
  });

  it('lists only the keys that differ', () => {
    expect(committed.staleConfigKeys({ A: '1', B: '2' }, { A: '1', B: '3', C: '4' })).toEqual([
      'B',
      'C',
    ]);
  });
});

describe('preflight-billing config gates (configFindings)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const preflight = require(path.join(REGROUP_DIR, 'scripts/preflight-billing.js'));
  const PIN = '2026-01-28.clover';
  const complete = (): Record<string, string> =>
    Object.fromEntries([
      ...preflight.CONFIG_REQUIRED.map((k: string) => [k, `value-${k}`]),
      ['STRIPE_API_VERSION', PIN],
      ['CONNECT_BASE_URL', 'https://regroup-app.com/connect'],
      ['TIER_BILLING_ENABLED', 'true'],
    ]);
  const check = (env: Record<string, string>, opts: Record<string, unknown> = {}) =>
    preflight.configFindings(env, { expectedApiVersion: PIN, ...opts });

  it('passes a complete go-live config with no findings', () => {
    expect(check(complete())).toEqual({ errors: [], warnings: [] });
  });

  // HIGH 80: a stale functions/.env.<project> without the flag deployed clean,
  // and every checkout was refused.
  it.each([undefined, '', 'TRUE', 'yes'])('blocks when TIER_BILLING_ENABLED is %p', (flag) => {
    const env = complete();
    if (flag === undefined) delete env.TIER_BILLING_ENABLED;
    else env.TIER_BILLING_ENABLED = flag;
    const { errors } = check(env);
    expect(errors.join('\n')).toMatch(/TIER_BILLING_ENABLED/);
  });

  it('only warns about missing price vars when the flag is explicitly false', () => {
    const env: Record<string, string> = { ...complete(), TIER_BILLING_ENABLED: 'false' };
    delete env.STRIPE_PRICE_TRAD_STARTER;
    const { errors, warnings } = check(env);
    expect(errors).toEqual([]);
    expect(warnings.join('\n')).toMatch(/STRIPE_PRICE_TRAD_STARTER/);
  });

  it('blocks missing price vars when billing is on, or under --strict', () => {
    const on = complete();
    delete on.STRIPE_PRICE_OXFORD_PLUS_ANNUAL;
    expect(check(on).errors.join('\n')).toMatch(/STRIPE_PRICE_OXFORD_PLUS_ANNUAL/);
    const off = { ...on, TIER_BILLING_ENABLED: 'false' };
    expect(check(off, { strict: true }).errors.join('\n')).toMatch(/STRIPE_PRICE_OXFORD_PLUS_ANNUAL/);
  });

  it('blocks a missing CONNECT_BASE_URL with billing off (rent onboarding needs it)', () => {
    const env = { ...complete(), TIER_BILLING_ENABLED: 'false', CONNECT_BASE_URL: ' ' };
    expect(check(env).errors.join('\n')).toMatch(/CONNECT_BASE_URL/);
  });

  it('blocks a STRIPE_API_VERSION that differs from the pin with billing off', () => {
    const env = { ...complete(), TIER_BILLING_ENABLED: 'false', STRIPE_API_VERSION: '2020-08-27' };
    expect(check(env).errors.join('\n')).toMatch(/STRIPE_API_VERSION is "2020-08-27"/);
  });

  it('blocks an unreadable pin with billing off', () => {
    const env = { ...complete(), TIER_BILLING_ENABLED: 'false' };
    expect(check(env, { pinProblem: 'renamed' }).errors.join('\n')).toMatch(/pinned Stripe API version/);
  });

  it('reads the pin this test assumes from functions/src/util/stripeApiVersion.ts', () => {
    const src = fs.readFileSync(path.join(REGROUP_DIR, 'functions/src/util/stripeApiVersion.ts'), 'utf8');
    expect(src).toMatch(new RegExp(`PINNED_API_VERSION\\s*=\\s*["']${PIN.replace('.', '\\.')}["']`));
  });
});

describe('scripts/deploy-batched.sh', () => {
  const scriptPath = path.join(REGROUP_DIR, 'scripts/deploy-batched.sh');
  // Comments dropped, as in deployList.test.ts: the header mentions the plain deploy.
  const script = fs.readFileSync(scriptPath, 'utf8').replace(/(^|\s)#.*$/gm, '$1');

  // Launch plan S4: it ran `firebase deploy` with no --project (so the
  // .firebaserc default, production) and no build (so whatever lib/ held).
  it('refuses to run without --project, before building or deploying anything', () => {
    // Stub firebase and npm first on PATH: each fails loudly if called, so
    // this test can never deploy or build, whatever the script does.
    const stubs = path.join(__dirname, 'fixtures/deploy-stubs');
    const r = spawnSync('bash', [scriptPath], {
      env: { ...process.env, PATH: `${stubs}:${process.env.PATH}` },
      encoding: 'utf8',
      timeout: 30000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--project/);
    expect(r.stderr).not.toMatch(/must not be called/);
  });

  it('names the project on every deploy and builds before the first batch', () => {
    const deploys = script.match(/firebase deploy[^\n]*/g) ?? [];
    expect(deploys.length).toBeGreaterThan(0);
    for (const line of deploys) expect(line).toMatch(/--project "\$PROJECT"/);
    expect(script.indexOf('run build')).toBeGreaterThan(-1);
    expect(script.indexOf('run build')).toBeLessThan(script.indexOf('firebase deploy'));
  });
});
