# Regroup: environment variables and secrets

How to set, change and check every environment variable and secret Regroup uses: Cloud Functions, the mobile app, the operator portal, the website, and the test harnesses. Checked against the code on 2026-11-25 (`origin/main` 430b4ee8). Other products in this monorepo have their own setup; this page covers `regroup/` only.

For the one-time production billing setup (which values, in which order, webhook endpoints) see [`../launch-readiness/billing-go-live-runbook.md`](../launch-readiness/billing-go-live-runbook.md). This page is the general reference that runbook relies on.

## The rules

1. **A secret never goes in git or in any `.env` file that ships.** A secret is anything that grants access or signs: Stripe secret and restricted keys (`sk_`, `rk_`), webhook signing secrets (`whsec_`), the SendGrid key, the recovery-api service key, server-side Google keys, and `service-key.json`. Production secrets live in Firebase Secret Manager only.
2. **Production deploy config has one source: `regroup/scripts/stripe-prices.env`** (committed, reviewed). `npm run env:write` copies it into the gitignored `functions/.env.phoenix-cleanhouse`. Change the committed file in a PR, then re-run `env:write`. Never hand-edit `functions/.env.phoenix-cleanhouse`.
3. **Don't keep a `functions/.env`.** Firebase deploys it for every project, and any key missing from `.env.<project>` silently falls back to it (see [Load order](#load-order-and-why-functionsenv-is-dangerous)).
4. **Anything bundled into an app or web page is public.** Mobile bundles, the portal and the website ship to devices and browsers, where anyone can read them. Only publishable keys, public URLs and Firebase client identifiers belong there.
5. **Live and test values never mix.** Production functions bind live price ids and live keys (`stripe:verify-live` proves it). Store builds bundle `pk_live_`. E2E builds and emulators use test or sandbox values only, and their guards refuse live keys.
6. **Never paste a secret value** into a chat, PR, issue, commit message, log line or screenshot. To show what a file holds, show its key names: `grep -oE '^[A-Z0-9_]+=' <file>`. The repo is public.

## Which kind is it?

| Kind           | Examples                                                                          | Where it lives                                                                     | Visible to                   |
| -------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------- |
| Secret         | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SENDGRID_API_KEY`                  | Firebase Secret Manager (production); `functions/.secret.local` (emulators)        | The functions that bind it   |
| Deploy config  | price ids, `CONNECT_BASE_URL`, `TIER_BILLING_ENABLED`, rent fee rates, `SUPPORT_EMAIL` (optional env var, default `admin@regroup-app.com`; absent unless added to `scripts/stripe-prices.env`) | `scripts/stripe-prices.env`, written to `functions/.env.phoenix-cleanhouse`        | Anyone who can read the repo |
| Client-public  | `STRIPE_PUBLISHABLE_KEY`, `RATS_WEB_URL`, Firebase web/app config, the Sentry DSN | Mobile `.env` or build shell; committed Angular `environment*.ts`; Firebase config | Anyone holding the app       |
| Runtime switch | `config/sales.open`, `config/rentCharges.paused`, `paywall/config.enabled`        | Firestore documents, set with `npm run switch:set` (dry run first)                 | Server; never an env var     |

If you can't tell whether a value is a secret, treat it as one.

## Cloud Functions (`regroup/functions`)

### Load order, and why `functions/.env` is dangerous

Firebase reads these files from `regroup/functions/` (all gitignored except `.env.example`):

| File                         | Deployed?                 | Used for                                                                                   |
| ---------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| `.env`                       | Yes, to **every** project | Nothing. Delete it; see below                                                              |
| `.env.<projectId>`           | Yes, to that project      | Production: `.env.phoenix-cleanhouse`, written by `env:write`. Staging: `.env.regroup-e2e` |
| `.env.local`                 | No (emulator only)        | Local emulator config; wins over the others in the emulator                                |
| `.secret.local`              | No (emulator only)        | Emulator values for `defineSecret` secrets (sandbox keys only)                             |
| `.env.demo-regroup-payments` | No (demo project)         | Written by the payment suite's setup (`e2e/scripts/run-payment-suite.sh`)                  |
| `.env.example`               | No (template)             | Documents every key. Not loaded by anything                                                |

Precedence is **per key**: `.env.<projectId>` overrides `.env` only for the keys it sets. A key it omits comes from `.env`. On 2026-11-25 this put another Stripe account's legacy `STRIPE_HOUSE_PRICE_ID`/`STRIPE_OXFORD_PRICE_ID` into production config: `stripe-prices.env` deliberately omits them, so they fell through to a stale generic `.env`. That same `.env` also held superseded annual price ids, which a production deploy would have used for as long as `.env.phoenix-cleanhouse` lacked them. `scripts/preflight-billing.js` reads the same merged set Firebase deploys, so it can't tell a value from `.env` apart from one in `.env.<projectId>`.

Don't use Firebase's reserved names, in `.env` files or as secret names: any key starting with `FIREBASE_`, `X_GOOGLE_` or `EXT_`, and runtime names such as `PORT`, `K_SERVICE` and `GCLOUD_PROJECT`. The full list is under "Reserved environment variables" in [Configure your environment](https://firebase.google.com/docs/functions/config-env#reserved-names).

### Changing production config (non-secret)

From `regroup/`:

1. **Edit `scripts/stripe-prices.env` in a PR.** Each value carries a comment saying where it comes from. A new Stripe price also gets a row in `scripts/stripe-product-values.md` and a line in the dated live-config log.
2. After it merges, from a clean checkout of `main`:
   ```bash
   npm --prefix functions ci
   npm --prefix functions run env:write -- --project phoenix-cleanhouse        # rewrites functions/.env.phoenix-cleanhouse wholesale
   npm --prefix functions run stripe:verify-live -- --project phoenix-cleanhouse # read-only: key is Regroup's account; every price live, active, USD, right amount and interval
   node scripts/preflight-billing.js                                              # also runs as functions.predeploy; --strict for a go-live check
   npm --prefix functions run build
   firebase deploy --only functions
   ```
3. **Confirm the runtime**, not just the file: Firebase Console → Functions → a function → Environment variables. The preflight checks the source files, not what's deployed.

`env:write` refuses unless every required key has a value (`REQUIRED_KEYS` in `functions/src/scripts/writeFunctionsEnv.ts`): the 12 tier price ids, `CONNECT_BASE_URL`, `STRIPE_API_VERSION`, `TIER_BILLING_ENABLED` and `RECOVERY_API_BASE_URL`. `STRIPE_API_VERSION` must equal the pin in `functions/src/util/stripeApiVersion.ts`, which the preflight checks.

**Adding a config key:**

- Read it through `process.env` in one place, with a clear error or a documented default when it's unset.
- Add it to `scripts/stripe-prices.env` with a comment.
- If the deploy must not ship without it, add it to `REQUIRED_KEYS` and to `CONFIG_REQUIRED` in `scripts/preflight-billing.js`.
- Document it in `functions/.env.example` as `[CONFIG]`, and add a test that pins the default or the refusal.

**Staging (`regroup-e2e`):** `env:write` refuses any project except production, so staging never gets production's values by accident. Write `functions/.env.regroup-e2e` by hand from the sandbox's own price ids and test-mode settings, and keep a copy outside the repo. The preflight refuses a deploy only when neither `functions/.env` nor `.env.<projectId>` exists, so a leftover `functions/.env` lets a staging deploy through without `.env.regroup-e2e`, carrying whatever that file holds. One more reason to delete it.

### Secrets (Firebase Secret Manager)

Nine secrets are defined with `defineSecret()` in `functions/src/config.ts`. Each function receives only the secrets listed in its own `secrets: [...]`.

| Secret                               | Value                                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`                  | Live secret or restricted key (`sk_live_`/`rk_live_`) of Regroup's account `acct_1GfryQKsstp3aqoP` |
| `STRIPE_WEBHOOK_SECRET`              | `whsec_` of the live `stripeEvents` endpoint                                                       |
| `STRIPE_CONNECT_WEBHOOK_SECRET`      | `whsec_` of the live `handleStripeConnectWebhook` (Connect) endpoint                               |
| `STRIPE_TEST_WEBHOOK_SECRET`         | `whsec_` of any test-mode endpoint aimed at the production URL (refused as wrong mode)             |
| `STRIPE_CONNECT_TEST_WEBHOOK_SECRET` | Same, for the Connect endpoint                                                                     |
| `STRIPE_CLIENT_ID`                   | Connect client id (`ca_`); bound on `disconnectStripeAccount`, never read                          |
| `SENDGRID_API_KEY`                   | SendGrid API key for transactional email                                                           |
| `GOOGLE_MAPS_API_KEY`                | Server key for the Geocoding and Time Zone APIs (`userIsAtMeeting`)                                |
| `RECOVERY_PLATFORM_API_KEY`          | Service key for recovery-api; must equal recovery-api's own `RECOVERY_PLATFORM_API_KEY`            |

**Set or change one:**

```bash
# from regroup/ (the .firebaserc default is phoenix-cleanhouse; name the project anyway)
firebase functions:secrets:set STRIPE_SECRET_KEY --project phoenix-cleanhouse        # prompts; the value never touches shell history
firebase functions:secrets:set STRIPE_SECRET_KEY --project phoenix-cleanhouse --data-file ./key.txt   # from a file; delete the file afterwards
```

- Use the prompt or `--data-file`. Don't use `echo sk_live_… | firebase …`: that puts the value in shell history and process listings.
- **A function keeps the secret version it was deployed with.** After setting a new value, redeploy every function that binds it, or it keeps using the old one. For a webhook secret that means `stripeEvents` or `handleStripeConnectWebhook`.
- Inspect without printing: `firebase functions:secrets:get NAME --project phoenix-cleanhouse` lists versions and their state. `functions:secrets:access NAME` **prints the value**, so use it only when you must, and never in a recorded terminal or a chat.
- Clean up: the CLI destroys some unused versions itself when you deploy a new one. `firebase functions:secrets:prune --project phoenix-cleanhouse` removes secrets no deployed function references, and `functions:secrets:destroy NAME@<version>` removes one version. A deployed function whose secret was destroyed fails silently, so check the bindings first.

**Rotating a secret** (a leak, a staff change, or routine):

1. Create the new credential at the provider (Stripe: roll the key or the endpoint's signing secret; SendGrid: a new key).
2. `functions:secrets:set` the new value.
3. Redeploy the functions that bind it, then check that they work (a webhook delivery succeeds, a test email sends).
4. Revoke the old credential at the provider, then prune the old secret version.

For a leaked secret, do step 4 as soon as step 3 is green. Assume anything committed to this public repo was copied: rewriting git history doesn't un-leak it.

**Adding a secret:**

- `defineSecret("NAME")` in `functions/src/config.ts`, bound in `secrets: [...]` on exactly the functions that read it, read with `.value()` inside the handler (never at module load).
- Add it to the secret list in `scripts/preflight-billing.js` so the preflight checks it exists.
- Add it to `functions/.env.example`, commented out, as `[SECRET]`.
- Set it in **every** project before the first deploy that binds it, and put a sandbox value in `functions/.secret.local` for the emulators.
- Don't rely on `firebase deploy` to catch a missing secret: whether the pinned CLI fails or prompts is unverified.

### Emulators and test suites

- **Manual emulators:** config in `functions/.env.local` (it overrides `.env` and `.env.<projectId>` in the emulator), secrets in `functions/.secret.local`. Sandbox or test values only, never live.
- **List every bound secret in `.secret.local`.** For a secret it doesn't list, the Functions emulator reads the deployed project's real value from Secret Manager with your application default credentials. A local run signed in to `phoenix-cleanhouse` could then use production's live Stripe key.
- **A fresh worktree** has neither file. Copy `functions/.secret.local` in from your main checkout (`regroup/CLAUDE.md`), never the other way round.
- **Payment suite** (`cd e2e && npm run test:payments`): reads the sandbox key and webhook secrets from `functions/.secret.local` and writes its own `functions/.env.demo-regroup-payments`. It never touches the manual emulators' files.
- **Maestro emulator flows** (`scripts/test-prep.sh` at the repo root) use the `demo-regroup-e2e` project and the same `.secret.local`.

## Mobile app (`regroup/mobile`)

The JS bundle gets exactly the names in `BUNDLED_ENV` (`mobile/scripts/bundled-env.js`): `STRIPE_PUBLISHABLE_KEY`, `RATS_WEB_URL`, `GOOGLE_MAPS_API_KEY`, plus the build-set `E2E_VARIANT` and `E2E_BUNDLE_MARKER`. Babel inlines each one as a string literal at bundle time, so **every value ends up in the shipped app**. App code reads them through `src/config/env.ts`, never `process.env` directly.

**Where values come from**, highest priority first: the build shell's exported variables, then (iOS) `ios/.xcode.env.local`, then `mobile/.env` (gitignored, read by dotenv).

| Name                     | Development and e2e                          | Store build                                                                                                                                     |
| ------------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `STRIPE_PUBLISHABLE_KEY` | `pk_test_…` (e2e bundles refuse `pk_live_`)  | `pk_live_…` (the release guard refuses anything else). Export it in the build shell rather than leaving it in `.env`, so e2e builds don't break |
| `RATS_WEB_URL`           | Optional; defaults to the production website | Optional                                                                                                                                        |
| `GOOGLE_MAPS_API_KEY`    | Optional                                     | Required (`check:env:release`). Restrict the key in Google Cloud to the app's bundle id and package name                                        |
| `E2E_VARIANT`            | Set per build by the e2e build types         | Must be unset. **Never put it in `.env`**: babel refuses                                                                                        |

- **Adding a name to `BUNDLED_ENV`** bakes its value into every build anyone can unzip. Only client-safe values qualify.
- **Checks:** `npm run check:env` (key present and `pk_`), and `npm run check:env:release` (adds `pk_live_` and the Maps key) before a store build. The release guard (`scripts/release-guard.js`) re-checks inside Android `release` and iOS Release/archive builds.
- **After changing a value:** Android bundle tasks re-bundle on their own (a digest of the bundled values is a Gradle input). Metro doesn't, so restart it with `npm start -- --reset-cache`.
- **Firebase app config** (`google-services.json`, `GoogleService-Info.plist`) holds public identifiers. The release guard requires production's (`phoenix-cleanhouse`) in store builds. The e2e staging variants copy theirs from `~/.config/regroup-e2e/` and fail without it.
- **Sentry DSN:** hardcoded in `src/config/sentry.ts`. A DSN is public by design. Source-map and debug-symbol upload for store builds: see [Sentry](#sentry-error-reporting) below.

## Operator portal (`regroup/portal`)

`tools/bundle.mjs` defines `process.env` as `{}` and sets only `NODE_ENV`, so no environment value reaches the portal bundle, including the mobile code it bundles. The bundle runs in browsers: never put a secret in portal source.

## Website (`regroup/web`, Angular)

- `src/environments/environment*.ts` are committed and hold Firebase web config and publishable keys. These are public identifiers; the pre-commit scan allowlists Firebase `AIza` keys only in client config.
- `src/environments/e2e-staging.generated.ts` is gitignored, generated by `npm run gen:e2e-staging` from the `regroup-e2e` web app config (template: `e2e-staging.generated.example.ts`).
- `web/functions/.env.<projectId>` files are committed on purpose: non-secret Firebase params for the SSR codebase (the one exception in the root `CLAUDE.md`). Secrets for those functions use `defineSecret`, as above.

## Sentry (error reporting)

Four places report errors to Sentry. Each is **off until it has a DSN**, so tests, emulators, dev builds and e2e builds send nothing (the mobile DSN is in the code, so the app withholds it itself in dev and e2e builds). A DSN only lets a client send events, so it is client-public, not a secret.

| What                                      | DSN lives in                                                                                                 | Reports from                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Mobile app                                | `mobile/src/config/sentry.ts` (set)                                                                          | Store and release builds (not dev, not e2e)                    |
| Website, browser                          | `SENTRY_WEB_DSN` in `web/src/app/sentry/sentry-browser.ts` (empty)                                           | The production build for `phoenix-cleanhouse` only             |
| Website, `ssr` function                   | `SENTRY_DSN` in `web/functions/.env.<projectId>` (unset)                                                     | That project's deploy; never the emulator                      |
| Cloud Functions (`regroup/functions`)     | `SENTRY_DSN` in `scripts/stripe-prices.env`, which `env:write` copies into `functions/.env.phoenix-cleanhouse` | That project's deploy; never the emulator or Jest              |

`SENTRY_DSN` is a plain environment variable, not a `defineString` param, so a deploy without it doesn't prompt; it just reports nothing. Don't hand-edit `functions/.env.phoenix-cleanhouse`: `env:write` rewrites it wholesale from `stripe-prices.env`.

**What is sent** (web, functions and the mobile app's JS errors): the error's type, its message with emails, phone numbers, long digit runs, tokens, Stripe keys and URL queries redacted, the stack's file/function/line, the environment (`production`, `staging`) and a few fixed tags (trigger kind, function name, webhook event type; on mobile the SDK's origin tags and `logException`'s context label). Nothing else: every event is rebuilt by an allowlist (`scrub.ts`, the same file in `functions/src/util/sentry/`, `web/functions/src/sentryScrub.ts`, `web/src/app/sentry/` and `mobile/src/config/sentryScrub.ts`), so no user, request URL, headers, cookies, body, breadcrumbs, extras or local variables. Firestore and Stripe ids in a message stay readable. No tracing and no replay anywhere; no sessions on web and functions.

**Mobile app (S15):** on JS events, `mobile/src/config/sentryPrivacy.ts` adds the OS name and version, device model and family, app version and build, the React Native engine info and source-map debug ids (never the device name, which is often the owner's name, or the locale or time zone). It keeps no breadcrumbs, in JS or native (`maxBreadcrumbs: 0`, which reaches the native SDKs), has tracing off, and keeps release-health sessions (crash-free rates: a release, a status and an install id). Native crashes, ANRs and app hangs are captured by the native SDKs and don't pass through the JS scrubber: they carry native stacks, the native exception's reason text, whatever device context the native SDKs attach with `sendDefaultPii` off (not checked field by field) and the native SDK's random per-install `user.id`, and no breadcrumbs. The JS events' duplicates of a JS crash are dropped natively, so a JS error is not sent twice. The server-side Data Scrubber on the mobile project (owner step 2 below) is the only scrubber the native reports pass through. A name or street address typed into an error message by code can't be detected; none of today's thrown messages or `logException` labels do that (checked when each was added).

### Owner steps (S11)

1. **Create two Sentry projects** in the organization that holds the mobile app's project (DSN id `4306202`): `regroup-web` (platform: Browser JavaScript) and `regroup-server` (platform: Node.js; the Cloud Functions and the `ssr` function share it, told apart by the `function` tag). Don't add Sentry's install snippet anywhere: the code is in place.
2. **In each new project, and in the mobile one:** Settings → Security & Privacy: turn on **Data Scrubber** and **Use Default Scrubbers**, and turn on **Prevent Storing of IP Addresses** (otherwise Sentry can record the IP address an event was sent from). These are the server-side backstop to the scrubber. Check the plan's event retention against the privacy policy's "Error logs (Sentry) 90 days".
3. **Put the DSNs in, in one PR:** the `regroup-web` DSN as `SENTRY_WEB_DSN` in `web/src/app/sentry/sentry-browser.ts`; the `regroup-server` DSN as `SENTRY_DSN=…` in `scripts/stripe-prices.env` and in `web/functions/.env.phoenix-cleanhouse` (both committed). For staging reports too, add the server DSN to `web/functions/.env.regroup-e2e` and to staging's hand-written `functions/.env.regroup-e2e`; their events carry `environment: staging`. In the same PR, narrow the CSP's `https://*.sentry.io` (`web/functions/src/csp.ts`) to the web DSN's ingest host (`https://o<org id>.ingest.<region>.sentry.io`), so injected script can't post to another Sentry account.
4. **Deploy:** functions as in "Changing production config" above (`env:write`, build, `firebase deploy --only functions`); the website with `npm run build` then `npm run deploy` from `regroup/web` (the CSP already allows `https://*.sentry.io`).
5. **Check:** Console → Functions → any function → Environment variables shows `SENTRY_DSN`. In Sentry, the first real error shows up under Issues with `environment: production`; don't throw a test error in production.

### Mobile source maps and debug symbols (AO-U8)

A store build uploads its JS source map and dSYMs (iOS) or source map (Android) with sentry-cli, so crash reports arrive readable. Configure it on the machine that archives, either way:

- **Variables:** export `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN` in the shell that runs `xcodebuild archive` or `./gradlew bundleRelease`. All three: a token alone (some tools export one globally) doesn't switch uploads on.
- **Files:** `mobile/ios/sentry.properties` and `mobile/android/sentry.properties` (gitignored) with `defaults.url=https://sentry.io/`, `defaults.org`, `defaults.project` and `auth.token`.

The token is a Sentry **Organization Auth Token** (Settings → Developer Settings → Organization Tokens; `sntrys_…`), which carries the source-map upload scopes. It is a secret: keep it out of the repo and out of `.env`.

Without either, an iOS archive skips both uploads and prints `Sentry: source map upload skipped (no sentry.properties, and SENTRY_ORG, SENTRY_PROJECT, SENTRY_AUTH_TOKEN not all set)`; an Android release bundle runs the upload task anyway, which has nothing to authenticate with (`@sentry/react-native`'s `sentry.gradle.kts`). `npm run check:env:release` now fails until one of the two is in place; `SENTRY_DISABLE_AUTO_UPLOAD=true` opts a build out explicitly (with a warning).

## Keeping secrets out of git and out of deploys

- **Pre-commit** (`scripts/git-hooks/pre-commit`; install with `./scripts/install-git-hooks.sh`) blocks Stripe keys (including `whsec_`, `sk_test_`, `rk_live_`), Anthropic, OpenRouter, AWS and GitHub tokens, private keys, and `AIza` outside allowlisted Firebase client config. Never bypass it with `--no-verify`.
- **Deploy upload:** `regroup/firebase.json` `functions.ignore` keeps `*.local` (`.env.local`, `.secret.local`), `service-key.json`, `.claude/` and `coverage/` out of the function source upload. `.env` and `.env.<projectId>` are uploaded on purpose (`deployConfig.test.ts` pins both behaviors).
- **`functions/service-key.json`** (Admin SDK credentials for local scripts) is gitignored. Download it from the Firebase Console when needed, and delete it when done.
- **If a secret gets committed or pasted somewhere public:** rotate it first (above), then remove it from the file. Report it in the PR without repeating the value.

## Stripe webhook drift check (GitHub Actions)

`.github/workflows/stripe-webhook-drift.yml` runs daily, on demand, and when the event spec or the handler changes on
`main`. It lists the webhook endpoints on the live account and on the `regroup-e2e` sandbox, and fails when either
differs from `regroup/e2e/src/stripeWebhooks.ts`. Fix a difference in the Dashboard (the endpoint → Update details →
Select events), which keeps the signing secret. Run it locally with `npm run webhooks:drift` in `regroup/e2e`.

It needs two secrets. Each is a **restricted key** whose only permission is **Webhook Endpoints: Read** (Dashboard →
Developers → API keys → Create restricted key). The job runs in the `stripe-live` environment (GitHub → Settings →
Environments), which admits only `main`, so set the live key there as an environment secret, not as a repository
secret: any workflow on any branch can read a repository secret. The staging key can stay a repository secret.

| Secret                               | Key                                                             |
| ------------------------------------ | --------------------------------------------------------------- |
| `STRIPE_WEBHOOK_READ_KEY_PRODUCTION` | `rk_live_` on `acct_1GfryQKsstp3aqoP`. A secret key is refused  |
| `STRIPE_WEBHOOK_READ_KEY_STAGING`    | `rk_test_` on the `regroup-e2e` sandbox `acct_1UUsyi44OQke4tKl` |

An unset secret fails the run rather than skipping it. Stripe error messages are reduced to their type in the output,
because they can quote part of the key.

## Regroup launch check (GitHub Actions)

`.github/workflows/regroup-launch-check.yml` runs the web and Stripe groups of `npm run launch:check` (`regroup/e2e`)
against production daily and on demand. It stays red while a checked launch task is open; the job summary lists each
result. The Google Cloud group runs only by hand, because CI has no Google Cloud identity.

It needs one secret, a **restricted key** on `acct_1GfryQKsstp3aqoP` (`rk_live_`; a secret key is refused) with
**Read** on Customer portal, Subscriptions, Prices and the account itself. Like the drift job, it runs in the
`stripe-live` environment (`main` only): set the key as an environment secret there.

| Secret                   | Key                                                                         |
| ------------------------ | --------------------------------------------------------------------------- |
| `STRIPE_LAUNCHCHECK_KEY` | `rk_live_` on `acct_1GfryQKsstp3aqoP`. The same key works for a local run |

An unset secret fails the run rather than skipping the Stripe group.

## Regroup payment suite (GitHub Actions)

`.github/workflows/regroup-payment-suite.yml` runs the payment suite (`npm run test:payments` in `regroup/e2e`) nightly
and on demand, against its own emulators and a Stripe sandbox used only by CI. It never uses `regroup-local`, so it
can't collide with a local run or its clock sweep. It stays red while a `fail` row in the coverage matrix is open; the
job summary lists the failed tests.

Create the sandbox once: Stripe Dashboard → Sandboxes → Create (e.g. `regroup-ci`), Connect on, **no webhook
endpoints**, default API version = `shared.STRIPE_API_VERSION` in `regroup/e2e/launch-config.json`. Then add, under
GitHub → Settings → Secrets and variables → Actions:

| Name                        | Kind     | Value                                                            |
| --------------------------- | -------- | ---------------------------------------------------------------- |
| `STRIPE_PAYMENTS_CI_KEY`    | secret   | The CI sandbox's `sk_test_` secret key                           |
| `E2E_CI_SANDBOX_ACCOUNT_ID` | variable | The CI sandbox's `acct_` id. Must not be any other known account |

An unset secret or variable fails the run rather than skipping it. The run writes the key and a random per-run
`whsec_` value to `~/.config/regroup-e2e` and `functions/.secret.local` on the runner, and deletes them at the end.

## Before a production functions deploy

- [ ] `functions/.env` doesn't exist (or holds nothing a production key could fall back to).
- [ ] `env:write -- --project phoenix-cleanhouse` ran from the commit you're deploying.
- [ ] `stripe:verify-live -- --project phoenix-cleanhouse` is green.
- [ ] Every secret the deploy binds exists in Secret Manager, with the preflight's secret check (or `--strict`) green.
- [ ] Built (`npm --prefix functions run build`) from a clean checkout. The predeploy hook doesn't build.
- [ ] After the deploy: the runtime environment variables match, and any rotated secret's functions were redeployed.

## Known gaps

- Sentry (web and functions): the website ships no source maps (`ng build --prod` makes none), so its stack traces are minified. A function that catches its own error and answers with it (rather than throwing) is not reported, except the two Stripe webhooks, which report their 500s and permanent failures. Errors inside the Angular render on the server go to Cloud Logging only. Mobile native crash reports skip the JS scrubber (see "Mobile app (S15)" above); the server-side Data Scrubber on the mobile project (owner step 2) is their backstop. A native `beforeSend` that redacts them is a follow-up, not a launch item (owner, 2026-12-02).

- The preflight accepts `functions/.env` alone as deploy config: it blocks only when neither that nor `.env.<projectId>` exists (`loadDeployConfig` and the no-config check in `scripts/preflight-billing.js`). Requiring `.env.<projectId>` would close the fallback for every project; until then, the checklist's first item is the guard.
