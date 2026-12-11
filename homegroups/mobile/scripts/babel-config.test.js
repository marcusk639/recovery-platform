/**
 * The Stripe publishable key reaches the bundle through babel: App.tsx reads
 * process.env.STRIPE_TEST_PUBLISHABLE_KEY and react-native-dotenv replaces it
 * with the value from homegroups/mobile/.env (falling back to the shell). If the
 * env plugin changes or stops reading .env, the key silently becomes undefined
 * and card entry and PaymentSheet are disabled (App.tsx). These tests pin that.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const CONFIG = path.resolve(__dirname, '..', 'babel.config.js');
const KEY = 'STRIPE_TEST_PUBLISHABLE_KEY';

describe('babel config', () => {
  it('inlines the Stripe key from a .env file when the shell does not set it', () => {
    const babel = require('@babel/core');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-babel-env-'));
    fs.writeFileSync(path.join(dir, '.env'), `${KEY}=pk_test_fixture\n`);
    const cwd = process.cwd();
    const saved = process.env[KEY];
    delete process.env[KEY];
    try {
      process.chdir(dir);
      const {code} = babel.transformSync(`const k = process.env.${KEY};`, {
        configFile: CONFIG,
        babelrc: false,
        filename: path.join(dir, 'x.js'),
      });
      expect(code).toContain('"pk_test_fixture"');
      expect(code).not.toContain('process.env');
    } finally {
      process.chdir(cwd);
      if (saved === undefined) {
        delete process.env[KEY];
      } else {
        process.env[KEY] = saved;
      }
      fs.rmSync(dir, {recursive: true, force: true});
    }
  });

  it('uses the React Native 0.88 babel preset', () => {
    jest.isolateModules(() => {
      const config = require(CONFIG);
      expect(config.presets).toEqual(['module:@react-native/babel-preset']);
    });
  });
});
