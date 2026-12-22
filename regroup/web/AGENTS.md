# Regroup web (Angular)

The Regroup website (package `sapp`): the marketing site, operator signup and checkout, my-account (Stripe billing
portal, reactivation, account deletion) and the app-link landing pages. Angular 9 with Angular Universal SSR, on
Firebase Hosting; the `ssr` function is the separate package [`functions/`](functions/AGENTS.md). Callables live in
`../functions/`, Firestore rules in `../mobile/firebase/`.

## Commands

Run from `regroup/web` after `npm ci`. The npm scripts that run the Angular CLI set
`NODE_OPTIONS=--openssl-legacy-provider` (the Angular 9 toolchain uses a legacy OpenSSL hash). A bare `ng …` and
`npm run prerender` don't: export it yourself.

```bash
npm start                                  # dev server on 0.0.0.0
npm run dev:ssr                            # dev server with SSR
npx tsc --noEmit -p tsconfig.spec.json     # CI: typecheck the specs
npm run test:scripts                       # CI: node --test on the script tests (deploy checks, app links, copy)
npm test -- --watch=false --browsers=ChromeHeadless --include=src/app/e2e-env.spec.ts   # Karma, one spec
npm run lint                               # TSLint (tslint.json), not ESLint
npm run build                              # build:ssr (browser, app-link files, server), then the functions build + copy
npm run test:ssr                           # render smoke of functions/dist; after build + `cd functions && npm ci`
```

Deploy (production unless `--project` says otherwise; owner approval required):

```bash
npm run build && firebase deploy --only hosting,functions:web:ssr          # production, global CLI
npm run gen:e2e-staging && npm run build:ssr:e2e-staging                    # staging build; full steps in docs
firebase deploy --project regroup-e2e --only hosting,functions:web:ssr --non-interactive
```

- `npm run deploy` and `npm run build:deploy` deploy to **production** (`.firebaserc` default `phoenix-cleanhouse`)
  with the local `node_modules/.bin/firebase`. `package.json` pins `firebase-tools ^8.0.0`, which predates codebases and
  params and is unverified for this package: use the global `firebase` CLI.
- `npm run e2e` fails: angular.json's Protractor target needs `e2e/protractor.conf.js`, which doesn't exist, and
  `e2e/src` holds only the CLI placeholder spec. There is no browser e2e harness for this app.

## Layout

- `src/app/app-routing.module.ts`: flat routes. `components/` (pages; `accounts/`, `billing/`, `pricing/`,
  `app-link-landing/`), `services/` (one per collection or callable wrapper), `entities/` (yup schemas), `guards/`,
  `sentry/`, `util/`.
- `src/app/services/functions/cloud-function.service.ts`: the wrapper for every callable the web uses. Their logic is in
  `../functions/`; change it there.
- `src/environments/`: `environment.ts` (dev), `environment.prod.ts`, `environment.e2e-emulator.ts`,
  `environment.e2e-staging.ts` with the generated, gitignored `e2e-staging.generated.ts`, and `e2e-staging-guard.ts`.
- `server.ts`: the Express SSR entry (`domino` shims `window`/`document`); `src/app/app.server.module.ts`.
- `scripts/`: the functions copy step, predeploy checks (`verify-ssr-target.js`, `verify-app-links.mjs`), the app-link
  generator and checker, the staging config generator, the SSR smoke, and their tests (`*.test.js`, `__tests__/`).
- `src/assets/js/`: third-party vendor scripts, loaded by `<script>` tags in `src/index.html`.
- `../app-links.json`: the one source for the universal-link files. `../_legacy/regroup-functions`: archived, don't edit.

## Conventions and invariants

- **SSR safety:** guard any code that touches `window`, `document`, jQuery or `Stripe` with
  `isPlatformBrowser(this.platformId)`; `ssr` runs components in Node. Call `$` through `jquery()` /
  `jqueryPlugin(name)` (`src/app/util/jquery.ts`) so a vendor script that failed to load can't blank the page.
- **The `**` route stays last** (`{ path: '**', component: ErrorComponent }`): without it an unknown URL throws, and
  under SSR the throw escapes the Universal handler without a response.
- **Hosting (`firebase.json`):** the `/connect/stripe-return` and `/connect/stripe-refresh` rewrites (to
  `stripeConnectReturn` / `stripeConnectReauth` in `../functions`) stay above `**` → `ssr`, and `CONNECT_BASE_URL`
  (`../functions/src/util/connectUrls.ts`) stays this site's `/connect` prefix, or Stripe Connect onboarding breaks after
  the operator enters bank details. `index.html` is in `ignore` on purpose: Hosting serves static files before rewrites,
  so an uploaded one would serve `/` unrendered. `**/.!(well-known)` keeps the app-link files.
- **Codebases:** `functions/` is codebase `web`, `../functions` is `default`. Firebase deletes functions missing from
  the codebase being deployed, so a shared codebase would let a web deploy delete every backend function. Always deploy
  `functions:web:ssr`. Don't confuse `ssr` with `universal` in `../functions` (a health check).
- **Prices, trial length and the sales switch come only from `getTierCatalog`** (`TierCatalogService`). No template
  types a trial length (`scripts/__tests__/trial-copy.test.mjs`); with `salesOpen: false`, pricing and signup show "Coming
  soon" instead of checkout.
- **Mirrored constants:** `CARD_AUTHENTICATION_REASON` and `NOT_CONFIRMED_MESSAGE`
  (`src/app/services/stripe/card-authentication.ts`) must equal `CARD_AUTHENTICATION_REASON`
  (`../functions/src/api/cardValidation.ts`) and `CARD_NOT_CONFIRMED_MESSAGE` (`../functions/src/api/checkoutCardSetup.ts`).
  `delete-account.copy.ts` follows `../functions/src/accountDeletion/`: change it when the orchestrator changes.
- **`/login?next=`** accepts only `loginReturnTarget`'s allowlist (`src/app/util/signup-return.ts`: `signup`,
  `delete-account`, exact match), so `next` is no open redirect. `/delete-account` deliberately has no `AuthGuard` (a
  partly deleted account without a `users` doc must be able to retry).
- **Sentry scrubber:** `src/app/sentry/scrub.ts` is one of four copies of `../functions/src/util/sentry/scrub.ts` (also
  `functions/src/sentryScrub.ts`, `../mobile/src/config/sentryScrub.ts`), all tested by
  `../functions/src/__tests__/util/sentryScrub.test.ts`; change all four together. Keep this copy TypeScript 3.8 and
  ES2018 with no regex lookbehind: older Safari can't parse it, which stops the bundle.
- **Sentry SDK** is `@sentry/browser` 7.120.4, pinned: `@sentry/angular` never supported Angular 9 and 8.x needs
  TypeScript 4.9. Revisit with the Angular upgrade.
- `src/environments/environment.ts` holds the Firebase web config inline, API key included. Firebase web API keys are
  public by design; don't move them to `.env`.
- **No Firestore rules here:** they are in `../mobile/firebase/firestore.rules` (a "no rules" finding scoped to `web/` is
  a false positive). A client write to a new collection needs a rule there.
- `CloudFunctionService` wraps callables no UI calls (`updatePaymentInfo`, `cancelUserSubscription`, `getPaymentMethod`,
  `verifyUserEmail`, `sendConfirmationEmail`); billing self-service is the Stripe portal. Confirm before wiring one up.

## Gotchas

- `dist/` and `functions/dist/` hold whatever built last. The predeploy checks the build's project, not its freshness:
  run `npm run build` before every production deploy. The functions build copies the Angular dist, so the Angular build
  comes first.
- Karma: the full suite isn't green, and a spec that renders an `<img>` crashes the karma server (UnhandledRejection;
  e.g. work, pricing-two). Check those templates in a `scripts/__tests__` node test.
- `.firebaserc`'s `rats-dev` hosting target is an unused legacy entry: `firebase.json` sets no `target`.
- `regroup/.gitignore` ignores `**/*.min.js` except `web/src/assets/js/`; `scripts/deploy-config.test.js` fails if a
  vendor script goes missing or ignored. The folder is exempt from the 300-line pre-commit limit.

## Before you finish

- `npx tsc --noEmit -p tsconfig.spec.json` and `npm run test:scripts`: CI's `regroup-web` job runs exactly these. No
  pre-push hook covers this package.
- Run the Karma specs you touched with `--include`; CI only typechecks them. `npm run lint` for TSLint.
- Build or deploy-config changes: `npm run build`, `cd functions && npm ci`, then `npm run test:ssr`.
- A `scrub.ts` change: `npm test -- src/__tests__/util/sentryScrub.test.ts` in `../functions`.

## Safety

- Production is the default project. Any deploy without `--project regroup-e2e` (including `npm run deploy`,
  `build:deploy`, and `functions/`'s `deploy` script) ships to `phoenix-cleanhouse`: get owner approval first.
- The predeploy hooks refuse a bundle built for the wrong project (production needs the `pk_live_` key from
  `environment.prod.ts`, so a dev build is refused). Don't edit `environment.prod.ts` without owner approval.
- Staging inputs live in `~/.config/regroup-e2e/` (mode 700/600) and are never committed. `functions/.env.<projectId>`
  are committed and hold non-secret params only; secrets go in Secret Manager (`defineSecret`).
- The production Play SHA-256 in `../app-links.json` is an owner input; never invent one.

## More detail

- [docs/deploy-and-staging.md](docs/deploy-and-staging.md): before a build, deploy or staging run; predeploy checks,
  app-link files, rendering and rewrites, the `e2e-emulator` build, vendor-script provenance, browser Sentry.
- [docs/routing-and-checkout.md](docs/routing-and-checkout.md): before changing routes, services, signup or checkout
  (`?from=app`, signed-in checkout, 3-D Secure), my-account, account deletion or the app-link landing page.
- [functions/AGENTS.md](functions/AGENTS.md): the `ssr` function, its params, CSP and render fallback.
- [`../../.claude/rules/regroup-callable-contracts.md`](../../.claude/rules/regroup-callable-contracts.md): what each
  callable the web calls accepts and refuses.
- [`../docs/operations/environment-and-secrets.md`](../docs/operations/environment-and-secrets.md) ("Sentry"): setup.
