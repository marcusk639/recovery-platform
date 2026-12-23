---
name: homegroups-run-emulators
description: Start the Homegroups Firebase emulators (Auth, Firestore, Storage, Functions) under the emulator-only project demo-homegroups-e2e, seeded with the e2e test accounts, or report status if already running
disable-model-invocation: true
---

# Start the Homegroups emulators

The emulators run under **`demo-homegroups-e2e`**, an emulator-only project id (the `demo-`
prefix makes Firebase refuse real resources), with the config `homegroups/firebase.e2e.json`.
Never start them with `recovery-connect-cad4b` or `homegroups-e2e`: those are real projects, and
`homegroups/firebase.json` has no `emulators` block.

All commands run from `homegroups/functions/`.

## Steps

1. **Check whether a suite is already up** (Homegroups, Regroup and detox-recovery share these
   ports, so only one can run at a time):

   ```bash
   node scripts/e2e/ports.js   # exit 0: all free. exit 3: busy, and it names the holder (pid, cwd)
   ```

   If it reports a Homegroups suite (cwd under `homegroups/`), report status and stop; reseed with
   `npm run e2e:seed` if asked. If another product holds the ports, stop and tell the user. Never
   kill the holder.

2. **Start and seed** (long-running; start it in the background and wait for `✅`):

   ```bash
   npm run e2e:emulators
   ```

   It aborts on a busy port, selects JDK 21, builds functions, writes `functions/.secret.local`
   (`npm run emulator:secrets`), starts the emulators, waits for every port, then seeds.

3. **Report**: the ports below, the UI at http://127.0.0.1:4000, and the accounts in
   `homegroups/e2e/testAccounts.json`.

## Ports

| Service   | Port |
| --------- | ---- |
| Auth      | 9099 |
| Functions | 5001 |
| Firestore | 8080 |
| Storage   | 9199 |
| UI        | 4000 |
| Hub       | 4400 |
| Logging   | 4500 |

## Stripe

- Test mode only, in the Homegroups App sandbox, through the Stripe CLI profile `homegroups`.
- The CLI profile can't provide an API key. The writer takes `HOMEGROUPS_E2E_STRIPE_SECRET_KEY` /
  `HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY`, else a test key already in `.secret.local`, else
  `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` from `homegroups-e2e` Secret Manager. Without a
  test key, Stripe callables fail.
- Webhooks: `npm run stripe:listen` in another terminal, then `npm run stripe:trigger:payment-succeeded`
  or `npm run stripe:trigger:invoice-paid`.

## Notes

- Stop with Ctrl-C (or stop the background task); it shuts the emulators down.
- `firebase deploy --config firebase.e2e.json` is blocked by a predeploy guard.
