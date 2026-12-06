import {
  assertLocalSandbox,
  E2E_LOCAL_SANDBOX_ACCOUNT_ID,
  E2E_SANDBOX_ACCOUNT_ID,
  LIVE_PRODUCTION_ACCOUNT_ID,
  localSandboxAccountIds,
  PRODUCTION_SANDBOX_ACCOUNT_ID,
} from '../stripeSandbox';
import { makeStripe } from './helpers/mockStripe';

// The nightly workflow (.github/workflows/regroup-payment-suite.yml) runs the payment
// suite against its own sandbox, named by E2E_CI_SANDBOX_ACCOUNT_ID, only in GitHub Actions.
const CI_ACCOUNT = 'acct_1CiSandbox0000';
const inActions = { GITHUB_ACTIONS: 'true', E2E_CI_SANDBOX_ACCOUNT_ID: CI_ACCOUNT };

describe('assertLocalSandbox with a CI sandbox', () => {
  it('accepts the CI sandbox in GitHub Actions when it has no webhook endpoints', async () => {
    const { stripe } = makeStripe({ accountId: CI_ACCOUNT });
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', inActions)).resolves.toBe(CI_ACCOUNT);
  });

  it.each([
    ['outside GitHub Actions', { E2E_CI_SANDBOX_ACCOUNT_ID: CI_ACCOUNT }],
    ['when GITHUB_ACTIONS is not exactly "true"', { ...inActions, GITHUB_ACTIONS: 'false' }],
    ['in GitHub Actions with no CI sandbox named', { GITHUB_ACTIONS: 'true' }],
  ])('refuses the CI sandbox %s', async (_case, env) => {
    const { stripe } = makeStripe({ accountId: CI_ACCOUNT });
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', env)).rejects.toThrow(
      /only the local sandbox/,
    );
  });

  it('refuses the local sandbox in GitHub Actions once a CI sandbox is named, so CI never shares it', async () => {
    const { stripe } = makeStripe({ accountId: E2E_LOCAL_SANDBOX_ACCOUNT_ID });
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', inActions)).rejects.toThrow(
      /only the CI sandbox/,
    );
  });

  it.each([
    ['the staging (e2e) sandbox', E2E_SANDBOX_ACCOUNT_ID],
    ['the local sandbox', E2E_LOCAL_SANDBOX_ACCOUNT_ID],
    ['the production-pointing sandbox', PRODUCTION_SANDBOX_ACCOUNT_ID],
    ['the live production account', LIVE_PRODUCTION_ACCOUNT_ID],
  ])('refuses a CI sandbox id that is %s, before calling Stripe', async (_case, accountId) => {
    const { mock, stripe } = makeStripe({ accountId });
    const env = { ...inActions, E2E_CI_SANDBOX_ACCOUNT_ID: accountId };
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', env)).rejects.toThrow(
      /needs its own sandbox/,
    );
    expect(mock.accounts.retrieve).not.toHaveBeenCalled();
  });

  it.each(['sk_test_pasted_by_mistake', 'acct_', 'ACCT_123', ' acct_123', 'acct_12-3'])(
    'refuses a malformed CI sandbox id (%j) without printing it, before calling Stripe',
    async (bad) => {
      const { mock, stripe } = makeStripe({ accountId: CI_ACCOUNT });
      const env = { ...inActions, E2E_CI_SANDBOX_ACCOUNT_ID: bad };
      let message = '';
      try {
        await assertLocalSandbox(stripe, 'sk_test_abc', env);
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toMatch(/E2E_CI_SANDBOX_ACCOUNT_ID is not a Stripe account id/);
      expect(message).not.toContain(bad.trim());
      expect(mock.accounts.retrieve).not.toHaveBeenCalled();
    },
  );

  it('still accepts the local sandbox outside GitHub Actions', async () => {
    const { stripe } = makeStripe({ accountId: E2E_LOCAL_SANDBOX_ACCOUNT_ID });
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', {})).resolves.toBe(
      E2E_LOCAL_SANDBOX_ACCOUNT_ID,
    );
  });

  it('still refuses a live key in CI, before calling Stripe', async () => {
    const { mock, stripe } = makeStripe({ accountId: CI_ACCOUNT });
    await expect(assertLocalSandbox(stripe, 'sk_live_abc', inActions)).rejects.toThrow(/live/);
    expect(mock.accounts.retrieve).not.toHaveBeenCalled();
  });

  it('still refuses a CI sandbox with a webhook endpoint', async () => {
    const { stripe } = makeStripe({
      accountId: CI_ACCOUNT,
      endpoints: [{ id: 'we_1', url: 'https://x', status: 'enabled' }],
    });
    await expect(assertLocalSandbox(stripe, 'sk_test_abc', inActions)).rejects.toThrow(
      /webhook endpoint/,
    );
  });
});

describe('localSandboxAccountIds', () => {
  it('is only the local sandbox outside GitHub Actions, whatever the env names', () => {
    expect(localSandboxAccountIds({ E2E_CI_SANDBOX_ACCOUNT_ID: CI_ACCOUNT })).toEqual([
      E2E_LOCAL_SANDBOX_ACCOUNT_ID,
    ]);
  });

  it('is only the CI sandbox in GitHub Actions when one is named', () => {
    expect(localSandboxAccountIds(inActions)).toEqual([CI_ACCOUNT]);
  });

  it('treats an empty CI sandbox id as unset', () => {
    expect(localSandboxAccountIds({ ...inActions, E2E_CI_SANDBOX_ACCOUNT_ID: '' })).toEqual([
      E2E_LOCAL_SANDBOX_ACCOUNT_ID,
    ]);
  });
});
