# Web App (Angular)

This directory contains the Angular web app for Regroup. Loaded by Claude Code automatically when working inside `web/`. See `../CLAUDE.md` for project-wide rules.

## Project Overview

**Regroup** (package name: `sapp`) is an Angular web app for sober living / recovery house management. It includes a marketing site with six theme components (five of them routed; see Routing & Themes), user accounts, Stripe billing, and SSR via Angular Universal.

Stack: Angular 9 · Firebase (Hosting, Cloud Functions, Auth, Firestore) · Stripe (ngx-stripe) · Angular Universal (SSR)

---

## Commands

### Development

```bash
npm start                         # Dev server on 0.0.0.0 (requires --openssl-legacy-provider)
npm run dev:ssr                   # Dev server with SSR
npx tsc --noEmit -p tsconfig.spec.json  # What CI runs: typecheck the specs
npm test -- --watch=false --browsers=ChromeHeadless --include=src/app/e2e-env.spec.ts
# Karma runs headless. CI only typechecks specs: the full suite is not green yet.
# A spec that renders an <img> crashes the karma server (UnhandledRejection; e.g.
# work, pricing-two): check those templates in a scripts/__tests__ node test.
npm run lint                      # TSLint
npm run e2e                       # DOES NOT WORK: angular.json points at e2e/protractor.conf.js,
                                  # which doesn't exist; e2e/src holds only the CLI placeholder spec
```

### Build & Deploy

```bash
npm run build:ssr                 # Production build + SSR server bundle
npm run build                     # Full build: build:ssr, then build:functions (functions tsc +
                                  # build:copy-to-functions). There is no copy:hosting script
npm run prerender                 # ng run sapp:prerender (route `/`); unused by any deploy, and
                                  # it doesn't set NODE_OPTIONS (see Gotchas)
npm run deploy                    # firebase deploy --only hosting,functions:web:ssr (see the
                                  # firebase-tools note in Gotchas)
npm run serve:ssr                 # run dist/sapp/server/main.js
npm run test:scripts              # node --test on the script tests listed in package.json
                                  # (copy, bundle check, staging config generator, deploy-config
                                  # invariants, app links, trial copy); CI runs it in regroup/web — typecheck
npm run test:ssr                  # render smoke test of functions/dist (after build:ssr,
                                  # functions npm ci, build:copy-to-functions); not in CI
npm run build:deploy              # Build + deploy in one command
```

`.firebaserc` defaults to `phoenix-cleanhouse`, so `npm run deploy` and `npm run build:deploy` deploy to **production**. Staging deploys always name `--project regroup-e2e`. Its `rats-dev` hosting target is an unused legacy entry: `firebase.json`'s `hosting` block sets no `target`, so no deploy reads it.

### Staging (`regroup-e2e`)

Deployed at <https://regroup-e2e.web.app>. Both halves (browser and SSR server) are built against staging. The bundle also carries production's whole environment object, including its `pk_live_` publishable key, unused: `e2e-staging-guard.ts` imports `environment.prod.ts` to refuse those values in the staging config.

Inputs, outside the repo in `~/.config/regroup-e2e/` (directory mode 700, files 600, never committed):

- `firebase-web-config.json`: the `regroup-e2e` web app's Firebase config (`firebase apps:sdkconfig WEB --project regroup-e2e`).
- `stripe-e2e-publishable-key.txt`: the e2e Stripe sandbox's `pk_test_` key, the bare value on one line. Without it the generator writes a placeholder: pages render, checkout doesn't work, and the staging deploy check refuses the build.

Committed: `functions/.env.regroup-e2e` (`SSR_MIN_INSTANCES=0`), so staging keeps no standing instance and the deploy doesn't need `--force`, and `functions/.env.phoenix-cleanhouse` (`SSR_MIN_INSTANCES=1`). Every deploy project needs its file: a non-interactive deploy refuses a param with no value, whatever its default. These files do not contain secrets and can be committed to git and github. They hold non-secret params only; secrets go in Secret Manager (`defineSecret`), never in these files.

```bash
npm run gen:e2e-staging           # writes src/environments/e2e-staging.generated.ts (gitignored),
                                  # applying e2e-staging-guard.ts's rules first: regroup-e2e
                                  # project, authDomain and bucket, no production value, pk_test_
npm run build:ssr:e2e-staging     # e2e-staging browser + server builds, then
                                  # scripts/verify-ssr-target.js on dist/sapp/*
(cd functions && npm ci && npx tsc)  # the smoke test resolves the bundle's externals from here
npm run build:copy-to-functions && npm run test:ssr   # local render smoke (/, /pricing, /signup, /login)
firebase deploy --project regroup-e2e --only hosting,functions:web:ssr --non-interactive
```

`dist/` and `functions/dist/` hold whichever build ran last, so rebuild with `npm run build` before any production deploy. The `predeploy` hooks in `firebase.json` refuse a bundle built for another project; they don't check that the build is fresh. Every hosting or functions deploy runs `verify-ssr-target.js --expect "$GCLOUD_PROJECT"` on everything that ships (`dist/sapp/browser`, `functions/dist/sapp/browser`, `functions/dist/sapp/server`), and requires the function's SSR template to be the hosted `index.html`. What each root needs:

- `regroup-e2e`: the staging id and web API key, and no placeholder Stripe key.
- `phoenix-cleanhouse`: the production id and the `pk_live_` key from `environment.prod.ts` (so a dev-mode `ng build` is refused), and nothing containing `regroup-e2e`.
- any other project: its id, and nothing containing `regroup-e2e`.

The staging builds use the production build settings (optimized, hashed, no source maps) and production mode; only the environment file differs. `scripts/deploy-config.test.js` holds that parity, the predeploy wiring, and a param value per project.

### Universal-link files (`apple-app-site-association`, `assetlinks.json`)

One source, `../app-links.json` (claimed paths `/invite`, `/app/*`, `/checkout-return`; per project: domain, iOS app IDs, Android package + SHA-256). `scripts/generate-app-links.mjs --project <id> --out <dir> [--root <public dir>]` writes the AASA and assetlinks files; `build:ssr` (project `phoenix-cleanhouse`) and `build:ssr:e2e-staging` (`regroup-e2e`) run it after the browser build. It refuses an unknown project, and any fingerprint that isn't a real SHA-256. Marketing and account pages (`/`, `/pricing`, `/signup`, `/my-account`, `/login`) are never claimed; Android path filtering lives in the mobile manifest.

- Firebase Hosting answers `/.well-known/apple-app-site-association`, `/apple-app-site-association` and `/.well-known/assetlinks.json` itself (empty AASA, `[]`), ahead of rewrites, so the build writes real files at those exact paths (`--root`), and `firebase.json`'s ignore keeps `.well-known` (`**/.!(well-known)`). The `/app-links/*.json` copies and the rewrites to them are only a fallback: what is served is the real files at the exact paths; headers set `Content-Type: application/json`.
- **Production fingerprint is an owner input.** `phoenix-cleanhouse`'s Play app-signing SHA-256 is still `<OWNER: Play app-signing SHA-256>` in `app-links.json`, so a production web build leaves `com.regroup.app` out of `assetlinks.json` (an empty list) and prints a WARNING until the owner adds it: Android App Links don't verify in production until then, and invitees open the app from the landing page. Any other non-SHA-256 value is refused. Staging uses the standard Android debug keystore fingerprint (the e2eStaging build is debug-signed).
- Predeploy: `scripts/verify-app-links.mjs --project "$GCLOUD_PROJECT"` (in the hosting `predeploy`) regenerates the files for the deploy's project and refuses a build whose five files are missing or differ, so a build for the wrong project can't ship its app IDs.
- Check a deploy: `node scripts/check-app-links.mjs https://regroup-e2e.web.app --project regroup-e2e` (the origin must be https on the project's own domain; `--allow-host localhost` is the only override; all three URLs: 200, `application/json`, no redirect, body equal to the generated files). Tests: `npm run test:scripts` (`scripts/__tests__/app-links.test.mjs`).

### Cloud Functions (`cd functions`)

```bash
npm run build                     # Compile TS (also copies Angular dist into functions/dist)
npm run serve                     # Build + start Firebase emulator
npm run deploy                    # Deploy functions only
```

---

## Architecture

### Repository Layout

```
src/app/
  components/    # UI components (accounts, billing, blogs, pricing, etc.)
  entities/      # Data models (House, Room, Guest, User, Meeting, Phase, etc.)
  guards/        # Route guards (AuthGuard)
  services/      # Angular services (app, auth, contact, functions, house, subscriptions)
  themes/        # 6 landing page theme components (theme-one through theme-six; theme-one is unrouted)
  util/          # Shared utilities

functions/
  src/index.ts   # One Cloud Function: `ssr` (Angular Universal SSR). Deployed under
                 # the `web` codebase, NOT `default` — see firebase.json.
  src/csp.ts     # The CSP header `ssr` sets (see Cloud Functions)

e2e/             # Protractor scaffold only: no protractor.conf.js, placeholder spec
```

### Rendering & Deployment

The app runs in two modes:

- **Browser**: `dist/sapp/browser/` — Hosting serves the JS/CSS/asset files directly.
  `index.html` is deliberately in `firebase.json`'s `ignore` list so it is NOT uploaded:
  Hosting matches static files before rewrites, so an uploaded `index.html` would make
  `/` serve the un-rendered CSR shell while every other route rendered server-side.
- **SSR**: `dist/sapp/server/main.js` — executed by the `ssr` Cloud Function. Hosting
  rewrites `**` to it, so every route with no matching static file is server-rendered.
  Two rewrites come first: `/connect/stripe-return` → `stripeConnectReturn` and
  `/connect/stripe-refresh` → `stripeConnectReauth`, both `default`-codebase functions
  in `../functions`. They are the Stripe Connect onboarding redirects, and
  `connectBaseUrl()` (`../functions/src/util/connectUrls.ts`) builds them from
  `CONNECT_BASE_URL`, which must be this site's `/connect` prefix. Change or reorder
  these rewrites and onboarding breaks after the operator enters bank details; keep
  them above `**`, and keep `CONNECT_BASE_URL` in step.

`server.ts` is the Express entry point for SSR; it uses `domino` to shim `window`/`document` globals in the Node environment. `src/app/app.server.module.ts` bootstraps the server-side module.

### Cloud Functions

This package's `functions/src/index.ts` defines exactly one function:

- **`ssr`**: HTTP function serving the Angular Universal SSR app. v2, `us-central1`,
  512MiB, `minInstances` from the `SSR_MIN_INSTANCES` param, set per project in
  `functions/.env.<projectId>` (1 for `phoenix-cleanhouse`, 0 for `regroup-e2e`). The min instance replaces cold-start warming — the
  former `warmWebsite` cron in this package only pinged a dev URL, and the
  `warmWebsite` that is actually deployed (from `../functions`) makes no HTTP
  request at all, so neither ever warmed this function.
  Node 22 (`functions/package.json` `engines`), `concurrency: 80`, `timeoutSeconds: 30`.
  A render gets `RENDER_DEADLINE_MS` (8 s); if it overruns or throws, `sendShell()`
  answers 200 with the function's own copy of `dist/sapp/browser/index.html`, so the
  route renders client-side instead of failing. That fallback is why the predeploy's
  `verify-ssr-target.js --identical` requires that copy to match the hosted `index.html`.
- **Sentry** (`functions/src/sentry.ts`, S11): off unless `SENTRY_DSN` is in
  `functions/.env.<projectId>` (none has it yet), and off in the emulator. `ssr` reports only
  its own two fallbacks, a render that threw and a render past the deadline, with the reason as a tag
  and never the URL, and flushes (at most 2 s) before it sends the shell. Same SDK and allowlist
  scrubber as `../functions` (`functions/src/sentryScrub.ts`, a copy of
  `../functions/src/util/sentry/scrub.ts`).
- **CSP** (`functions/src/csp.ts`): `ssr` sets `CONTENT_SECURITY_POLICY` on every HTML
  response, the fallback shell included. It is sent as
  `Content-Security-Policy-Report-Only` unless `CSP_ENFORCE=true`, and nothing in the
  repo sets `CSP_ENFORCE`, so it is report-only today. There is no `report-uri` /
  `report-to`, so violations show only in each visitor's devtools console. Static files
  served by Hosting get no CSP: `firebase.json` has no `headers` block.

**Deployed under the `web` codebase.** `../functions` owns the `default` codebase.
Firebase deletes any function missing from the codebase being deployed, so if both
packages shared `default`, deploying either would delete the other's functions —
a web deploy would have removed every backend function (63 today; `ALL_FUNCTIONS` in
`../scripts/deploy-batched.sh` lists them). Keep them separate.

Do not confuse the `ssr` function with `universal` in `../functions`: that one is a
health-check catch-all (`/health`, `/healthz`) with no SSR logic, despite the name.

All **callable** functions consumed by `CloudFunctionService` (`src/app/services/functions/cloud-function.service.ts`) are implemented in the sibling `../functions/` directory within the monorepo (deployed to the same `phoenix-cleanhouse` Firebase project). Modifications to callable logic belong in `../functions/` (see `../functions/CLAUDE.md`), not here.

`CloudFunctionService` wraps ten callables, five of them reachable from the UI: `createOperatorSubscription` (`BillingInfoComponent.buy()`), `getTierCatalog` (`TierCatalogService`), `createBillingPortalSession` (`MyAccountComponent.openBillingPortal`), `reactivateOperatorSubscription` (`PlanReactivateComponent`), and `deleteAccount` (`AccountDeletionService`, and `AuthService`'s failed-signup cleanup). The other five (`updatePaymentInfo`, `cancelUserSubscription`, `getPaymentMethod`, `verifyUserEmail`, `sendConfirmationEmail`) have no UI caller; billing self-service is delegated to the Stripe portal, so confirm that before wiring one up. The former standalone `regroup-functions` repo has been merged into the monorepo and archived at `regroup/_legacy/regroup-functions` — do not edit the archived copy.

### Data Layer

All Firestore services extend `BaseFirestoreService<T>` (`src/app/services/base-service.ts`), which wraps a named Firestore collection with typed CRUD operations (`get`, `getByAttribute`, `create`, `update`, `delete`, `add`).

### Authentication & Authorization

`AuthService` extends `BaseFirestoreService<User>` and manages Firebase Auth state. The `User` entity uses boolean flags (`isAdmin`, `isGuest`, `isSuperAdmin`) and relational IDs (`adminId`, `guestId`, `houseId`) to encode role membership. `AuthGuard` protects the `/my-account` route.

Auto-login calls `doAutoLogin()` which sets Firebase persistence then resolves `onAuthStateChanged` to rehydrate the user from Firestore.

### Domain Model

- **Operators** (admins) manage Houses, Rooms, and Residents
- **Residents** (guests) live in houses and participate in chores, meetings, phases
- **Subscription** billing (Stripe) is per-operator; `OperatorSubscription` tracks Stripe customer/subscription IDs on the `User` entity
- Schema validation uses `yup` on entities (see `src/app/entities/`)

### Key Services

| Service                | Collection      | Purpose                                                                                  |
| ---------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `AuthService`          | `users`         | Auth state, login/signup, user CRUD                                                      |
| `HouseService`         | `houses`        | House lookup by ID                                                                       |
| `SubscriptionService`  | `subscriptions` | Newsletter email capture only (see below)                                                |
| `TierCatalogService`   | —               | `getTierCatalog` callable, cached per session; prices, `trialDays`, `salesOpen`          |
| `ContactService`       | `contact`       | Contact form                                                                             |
| `BetaService`          | `beta-users`    | Beta email allowlist (`beta-users/users`); injected into `SignupComponent`, never called |
| `CloudFunctionService` | —               | Wraps all callable Firebase Functions                                                    |
| `AppService`           | —               | App name and a `route()` navigation helper                                               |
| `ModalService`         | —               | App-level modal state                                                                    |
| `LocalStorageService`  | —               | Browser localStorage wrapper                                                             |
| `AccountDeletionService` | —             | Re-auth + `deleteAccount` callable for `/delete-account` (see Routing: Account deletion) |

Prices, the trial length and the sales switch come only from the catalog (launch P5 Task 12). `OrderSummaryComponent` takes `trialDays` as an input and shows no trial line without one; no template types a trial length (`scripts/__tests__/trial-copy.test.mjs`). With `salesOpen: false`, the pricing page shows "Coming soon" in place of the checkout link and `/signup` shows "Coming soon" in place of the picker and card form, so `createOperatorSubscription` is never reached (the callable refuses on its own too). With the catalog unavailable, both show an error and no price.

`SubscriptionService.pushEmail` appends to the `subscriptions/emails` doc. Its `housePrice` / `residentPrice` fields are leftovers that nothing reads; pricing comes from `TierCatalogService`.

### Routing & Themes

Flat route structure in `app-routing.module.ts`. Default route (`/`) and `/theme-two` render `ThemeTwoComponent`. The template's other demo pages (`theme-three` to `theme-six`, the blog pages, `reviews`, `faq`) redirect to `/`. `ThemeOneComponent` is imported but has no route, so `/theme-one` falls through to the catch-all and renders `ErrorComponent`. Auth-protected route: `my-account` (uses `AuthGuard`); `delete-account` checks the session itself (see Account deletion).

- `/billing` redirects to `/my-account`, which hosts the Stripe billing portal.
- **Opened from the app (`?from=app`).** The mobile app opens `/pricing` and `/my-account` in the system browser with `?from=app` (`regroup/mobile/src/services/webBilling.ts`); it has no billing WebView. The flag survives `AuthGuard` → `/login` → `/my-account` and pricing → `/signup`. `/signup` offers "Sign In" with or without it (AA-07): the link goes to `/login?next=signup` with the plan (`houseType`, `tier`, `period`) and `from=app`, and `/login` with `next=signup` returns to `/signup` with only those (`util/signup-return.ts` `loginReturnTarget`, whose only other value is `delete-account`, see Account deletion), where the signed-in checkout below takes over; `/login`'s own "Sign Up" link carries the plan and `from=app` over too. That is how an existing account opened from the app's "View plans", in a browser with no Firebase session, buys a plan. With the flag, a completed signup checkout navigates to `/checkout-return?result=success`, and `my-account` shows "Return to Regroup" (`/checkout-return?result=portal`) and keeps the flag in the portal's return URL. Without it nothing changes.
- **Signed-in checkout (launch item M9).** On `/signup`, a signed-in, non-anonymous web user (`AuthService.signedInAccount`) skips the account step and the email-in-use check and goes straight to the card step once a plan is chosen. `billing-info` then calls `AuthService.subscribeExistingOperator`, which never creates or deletes an account (`subscribeOperator`'s `cleanupOrphanedAccount` is for new signups only). The page mirrors the server's refusals from the stored record (`accountNoticeFor`): a live plan, or an ended (`canceled` or `incomplete_expired`) tier plan still for sale, links to `/my-account` (Reactivate lives there, and offers both statuses); an ended plan Reactivate can't restart goes to the card step, and a resident or staff account is told to sign out and use another email. The server decides (`createOperatorSubscription` reads the stored record, `functions/CLAUDE.md`); a refusal at the card step shows its message, with the `/my-account` link for `details.reason` `plan-exists` / `plan-ended`. `?from=app` hands back after checkout as for a new signup. Without `from=app` the success card names the email to sign in with and shows the App Store and Google Play links (AA-18; `APP_STORE_URL` / `PLAY_STORE_URL` from `app-link-landing.component.ts`). No welcome email is sent: checkout emails only `admin@regroup-app.com` (`createOperatorSubscription` in `../functions/src/callable/subscriptions.ts`, and the `sendSubscriptionUpdateEmail` trigger); nothing goes to the operator. There is no browser e2e harness in `regroup/web` (Protractor is dead); Karma specs cover the page.
- **App-link landing page.** `/invite`, `/checkout-return` and `/app/**` (the paths `regroup/app-links.json` claims) render `AppLinkLandingComponent`: one "Open in Regroup" button with the same route and query on `regroup-app://` (`/checkout-return` → `app/checkout-return`) plus the store links. It only shows when the OS didn't open the app. An invitation's token is in the fragment (`/invite#token=…`), which the server never receives: the server render of `/invite` shows neither the button nor the incomplete-link message, and the browser render moves the token into `regroup-app://invite?token=…`.
- **Account deletion (owner request 2026-11-29).** my-account's Privacy section links every signed-in account (operator in any plan state, staff, resident) to `/delete-account` (`DeleteAccountComponent`). The page lists what is deleted and what the house keeps (`delete-account.copy.ts`, written from `../functions/src/accountDeletion/`; change it when the orchestrator changes), warns an operator that deleting closes the houses they own (shown when the stored user doc has a `subscriptionId` or `customerId`: the server's `hasSubscription`; its other test, owning a house by `ownerId`/`superAdminId`, isn't readable from the web, because house reads need a house claim), takes the password, asks for a second confirmation, then `AccountDeletionService.deleteMyAccount` re-authenticates (`reauthenticateWithCredential`, email + password), force-refreshes the token and calls `deleteAccount`, the same callable as mobile (it refuses a sign-in older than 300 s, `../functions/CLAUDE.md`). It mirrors mobile `services/account.ts`: after a failure it reloads the Auth user, treats `auth/user-not-found` as an earlier deletion that succeeded, and signs out with "couldn't confirm" when it can't tell. Callable messages are shown as text for `failed-precondition` (stale sign-in, unverifiable billing), `permission-denied` (demo account) and `internal` with `details.partial`; anything else gets a generic message. Success signs out and lands on `/account-deleted`. Web sign-in is email + password only (anonymous accounts can't delete; an account with no `password` provider is told to email support). `/delete-account` has no `AuthGuard`: the guard needs the `users` doc, and an account a partial deletion left without it must still be able to retry; the component requires a signed-in, non-anonymous Auth user itself and sends anyone else to `/login?next=delete-account`; `LoginComponent` returns there after sign-in. `/login`'s `next` has one allowlist, `loginReturnTarget` in `src/app/util/signup-return.ts`: `signup` (with the plan and `from=app`) and `delete-account` (nothing carried), exact match only; anything else, an absolute URL or `//host` included, goes to my-account, so `next` is no open redirect. Specs: `account-deletion.service.spec.ts`, `delete-account.component.spec.ts` (run locally with `--include`; CI only typechecks them).
- **3-D Secure (S4).** Stripe.js comes from the `js.stripe.com/v3` script tag in `index.html` (always the current v3); ngx-stripe 9 wraps it with the @stripe/stripe-js 1.5 types, which predate `handleNextAction`, so `src/app/services/stripe/card-authentication.ts` reaches the raw instance through `StripeService.getInstance()`. Checkout: when `createOperatorSubscription` refuses with `details.reason` `card-authentication-required`, `AuthService.checkout` shows the bank's step (`stripeCardAuthenticator`, Stripe.js `handleNextAction` on `details.clientSecret`) and calls again with `details.setupIntentId`; a failed or cancelled step rejects with Stripe's message or a fixed fallback (Stripe.js's own thrown errors are developer text: logged to the console, not shown) and makes no second call (nothing is charged). Once the server has handed over the step, a new signup's account is never deleted, whether the step or the second call failed (`CardAuthenticationFailure`, `isCardAuthenticationFailure`): a long step can leave a sign-in too old for `deleteAccount` (300 s), and a second call that failed ambiguously may have left a subscription the record doesn't name yet, which `deleteAccount` wouldn't cancel (the retry is refused as `unrecorded-subscription` instead). The account is kept, signed in, and `billing-info` retries it as an existing account (`accountKept`); if the session is gone it says "Your account was created. Sign in to finish choosing a plan." with a link to `/login?next=signup` and the plan. Reactivate: when the result carries `paymentAction.clientSecret` (first payment needs confirming; plan recorded `incomplete`), `PlanReactivateComponent` shows the step; a failure, or a result with no step, points to Manage Billing with Stripe's 23-hour deadline (the subscription then ends `incomplete_expired`, nothing charged). `CARD_AUTHENTICATION_REASON` and `NOT_CONFIRMED_MESSAGE` must equal their `../functions` counterparts. Both are click handlers, so they never run under SSR. Karma specs cover them (`auth-service.service.spec.ts`, `plan-reactivate.component.spec.ts`); the bank's challenge itself has no automated browser test (coverage row SUB-112).
- `{ path: '**', component: ErrorComponent }` must stay the last route. Without it an unknown URL makes the router throw; under SSR that throw escapes the Universal handler without a response. Before the catch-all and the render deadline existed, the `ssr` function then hung until it timed out.

---

## Error reporting (Sentry, S11)

`src/app/sentry/`: `sentry-browser.ts` (options and init, called from `main.ts` before
bootstrap) and `sentry-error-handler.ts` (Angular `ErrorHandler`, in `AppModule`'s providers: it
still logs to the console, and reports only in the browser). On only in a production build whose
Firebase project is `phoenix-cleanhouse` and with `SENTRY_WEB_DSN` set; it is empty until the
owner creates the project (`../docs/operations/environment-and-secrets.md`, "Sentry"), so dev,
e2e-emulator and e2e-staging builds never report.

- **SDK:** `@sentry/browser` 7.120.4, pinned. `@sentry/angular` has never supported Angular 9 (its
  peers start at Angular 10) and 8.x needs TypeScript 4.9, so this is the plain browser SDK, the last
  major with TypeScript 3.8 types, plus our own handler. Revisit with the Angular upgrade.
- **Privacy:** `sendDefaultPii: false`, `defaultIntegrations: false` (so no click, console, XHR or
  navigation breadcrumbs and no request URL, user agent or referrer), no sessions, tracing or
  replay, and `scrub.ts` rebuilds every event from an allowlist. `scrub.ts` is a copy of
  `../functions/src/util/sentry/scrub.ts`, tested from there (`sentryScrub.test.ts` covers all
  four copies, the mobile app's included); keep it TypeScript 3.8 and ES2018, with no regex
  lookbehind (older Safari can't parse it, which would stop the bundle).
- The CSP allows `https://*.sentry.io` in `connect-src`. Production builds have no source maps, so
  Sentry shows minified stacks.

## Gotchas

- **Local firebase-tools is 8.2.0**: `npm run deploy` and the other npm scripts use `node_modules/.bin/firebase` (`firebase-tools ^8.0.0`), which predates functions codebases and params. The staging deploys above used the global CLI (15.x). Unverified whether 8.2.0 can deploy this package at all: use the global `firebase` for deploys until it is upgraded or checked.
- **Vendor scripts (`src/assets/js/`, #180)**: `src/index.html` loads them as plain `<script>` tags. They were missing from every build until #180 (`regroup/.gitignore` ignored `**/*.min.js`; it now has an exception for this folder), and `scripts/deploy-config.test.js` fails if one goes missing or ignored again. The folder is third-party code, exempt from the pre-commit 300-line limit. Sources: `jquery-3.3.1.min.js`, `popper.min.js` (popper.js 1.14.7, `dist/umd`) and `bootstrap.min.js` (4.3.1, `dist/js`) are the npm releases, unmodified. `plugins.min.js` (Waypoints, counterup, Slick, Owl Carousel, fancyBox, AOS, WOW, countdown, Font Awesome 5.11.2 JS) and `scripts.js` (the sApp theme's init) are this site's own 2022 copies, restored from the Wayback Machine snapshots of regroup-app.com (2022-06-25): `plugins.min.js` byte for byte, `scripts.js` with one change, `.app-screenshots` → `.app-screenshots.not('.slick-initialized')`, because `ScreenshotOneComponent` already starts that slider and Slick throws on a second init, aborting the rest of the theme's ready handler. Code that calls `$` still goes through `jquery()` / `jqueryPlugin(name)` in `src/app/util/jquery.ts`, so a script that fails to load can't blank the page.
- **`--openssl-legacy-provider` required**: The npm scripts that run the Angular CLI for a build, serve, test, lint or e2e (`start`, `test`, `lint`, `e2e`, `dev:ssr`, `build:ssr`, `build`, `build:ssr:e2e-staging`) set `NODE_OPTIONS=--openssl-legacy-provider`, because the Angular 9 toolchain uses a legacy OpenSSL hash function. Running `ng serve` directly without this flag will fail. `prerender` (`ng run sapp:prerender`) runs the CLI without it, so export the flag yourself before running it. `serve:ssr` and `test:ssr` run plain `node` on built output and don't set it.
- **Functions build copies Angular dist**: `functions/package.json` build is `tsc && cd .. && npm run build:copy-to-functions` (`scripts/copy-ssr-to-functions.js`), which copies the Angular build output into the functions package. The Angular app must be built before the functions.
- **Firebase API key in source**: `src/environments/environment.ts` contains the Firebase config with API key inline. This is expected — Firebase API keys are meant to be public (security enforced via Firestore rules and Auth). Do not move them to `.env`.
- **Protractor E2E is a dead scaffold**: `angular.json`'s `e2e` target uses Protractor (Angular 9 era) with `e2e/protractor.conf.js`, which doesn't exist, so `npm run e2e` fails. The only spec, `e2e/src/app.e2e-spec.ts`, is the CLI placeholder that expects "sapp app is running!". There are no working browser E2E tests for this app.
- **`e2e-emulator` configuration**: `ng serve --configuration e2e-emulator` (or `ng build`) swaps in `environment.e2e-emulator.ts`: the `demo-regroup-e2e` project id (emulator-only, so nothing reaches production) and the emulator ports from `../mobile/firebase/firebase.json` (auth 9099, firestore 8080, storage 9199) plus functions 5001. It is fail-closed: the `APP_INITIALIZER` in `src/app/emulator-providers.ts` aborts bootstrap unless the id is a `demo-` id and all four emulators answer. CSR only: `server` and `serve-ssr` have no `e2e-emulator` configuration. No npm script wraps it, and remember `NODE_OPTIONS=--openssl-legacy-provider`.
- **TSLint, not ESLint**: Linting uses TSLint (`tslint.json`), which is deprecated but matches the Angular 9 toolchain.
- **No `firestore.rules` in `web/`**: the shared Regroup rules live in `../mobile/firebase/firestore.rules` (a `security-reviewer` "no rules" flag scoped to `web/` is a false positive). Any new client-side write to a new collection needs a rule there.
- **SSR safety**: Any code path that touches `window`, `document`, jQuery, or `Stripe` must be guarded with `isPlatformBrowser(this.platformId)`. The `ssr` Cloud Function executes components in Node — unguarded browser-only code throws there. Existing guards live in `AuthGuard`, `MyAccountComponent.openBillingPortal`, header components.

---

## Claude Code Automations

Hooks in `.claude/settings.json`: `block-prod-env.sh` blocks edits to `environment.prod.ts`; `lint-on-edit.sh` runs TSLint on edited `.ts` files (non-blocking). Agent: `.claude/agents/security/security-reviewer.md`. These, and the context7 server in `.mcp.json`, apply only when a Claude session is started in `regroup/web`; a session started at the repo root or in `regroup/` doesn't load them. The web skills (`regroup-web-deploy`, `regroup-web-new-firestore-service`) live in the repo-root `.claude/skills/`. Details: `../docs/technical/web/claude-automations.md`.
