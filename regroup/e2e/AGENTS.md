# regroup/e2e

Regroup's cross-package test and launch tooling (Jest + ts-node, Node 22): the payment suite (server tests with real
Stripe test objects against emulators), the launch check, the Stripe webhook drift check, Stripe sandbox setup and
staging smoke scripts. The Maestro app flows are in `../mobile/maestro/`.

## Commands

```bash
npm ci
npx jest                          # unit tests (CI job regroup-e2e); skips *.server.test.ts
npm run test:payments [-- <file filter> | -- -t "<name>"]   # payment suite: emulators + local Stripe sandbox
npm run payments:setup            # prepare the regroup-local sandbox and the emulator env (test:payments runs it)
npm run e2e:preflight             # local toolchain check (Java, Android SDK, Playwright, ...)
npm run launch:check -- [--project phoenix-cleanhouse|regroup-e2e] [--only gcp,http,stripe,sentry]   # read-only
npm run webhooks:drift            # read-only: live webhook endpoints vs src/stripeWebhooks.ts (needs read keys)
npm run e2e:stripe-setup -- --platform-url <url> --connect-url <url>   # e2e sandbox: prices, webhooks
npm run e2e:gen-env               # writes ../functions/.env.<project> files from the sandbox prices
npm run e2e:new-house             # a new test house in the manual emulators (needs E2E_TEST_PASSWORD)
npm run e2e:staging-operator -- --house-type <traditional|oxford> --tier <tier>   # signs up an operator on staging
npm run e2e:staging-dispute-evidence   # staging smoke test of dispute evidence upload
```

## Conventions and invariants

- Two Jest configs: `jest.config.js` ignores `*.server.test.ts`; `jest.payments.config.js` runs only those, one worker,
  180 s timeout, with `src/payments/harness/openSales.ts` as `globalSetup` (checkout refuses while `config/sales` is
  missing). Name a test that needs emulators or Stripe `*.server.test.ts`.
- `scripts/run-payment-suite.sh` is the only way in: it runs the sandbox setup, builds `../functions`, unsets every
  secret the functions declare, and starts `../firebase.payments.json` as `demo-regroup-payments`. The harness
  (`assertSafeTarget` in `src/payments/harness/guards.ts`) refuses a run that targets anything else or still has a
  secret exported, so don't call the payment Jest config directly.
- The suite reads the regroup-local sandbox key from `../functions/.secret.local` and writes its own
  `../functions/.env.demo-regroup-payments`, never the manual emulators' `.env.demo-regroup-e2e`. `.secret.local` belongs to
  the checkout: run the suite from a separate worktree rather than swapping values back and forth.
- Sandbox and staging inputs live outside the repo in `~/.config/regroup-e2e/` (keys, prices, webhook secrets,
  service account). Scripts print file names and ids, never a key.
- Coverage rows the suite proves are in `../mobile/docs/e2e/coverage-matrix.md`; red rows are deliberate (`../AGENTS.md`).

## Safety

- `launch:check` defaults to `phoenix-cleanhouse` and is read-only against everything it touches; `webhooks:drift`
  is read-only (it needs `rk_` read keys for staging and production).
- The staging scripts write to `regroup-e2e` (Firebase and the e2e Stripe sandbox), never production. Use test-mode
  keys only; the CI workflows refuse anything else.

## Before you finish

- `npx jest` (CI `regroup-e2e`). Payment, subscription or webhook changes: `npm run test:payments -- <filter>`; a
  Stripe test-clock stall can time a lifecycle test out, so rerun it alone with `-t` before calling it red.
- Scheduled CI at the repo root: `regroup-payment-suite.yml` (nightly, CI sandbox), `regroup-launch-check.yml` and
  `stripe-webhook-drift.yml` (daily).

## More detail

- `../mobile/maestro/README.md`: payment suite setup, the sandboxes and the manual emulators.
- `../docs/operations/environment-and-secrets.md` ("Regroup payment suite", "Regroup launch check", "Stripe webhook
  drift check"). `../docs/operations/stripe-testing.md`: Stripe test-mode practice.
