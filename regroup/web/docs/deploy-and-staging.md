# Regroup web: build, deploy, staging and app links

Reference for `regroup/web` builds and deploys. The short rules are in [`../AGENTS.md`](../AGENTS.md); the `ssr`
function is in [`../../functions/AGENTS.md`](../functions/AGENTS.md).

## Build and deploy scripts

| Script                            | What it does                                                                                                                                                                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build:ssr`               | Production browser build, then `scripts/generate-app-links.mjs --project phoenix-cleanhouse`, then the server bundle                                                                                     |
| `npm run build`                   | `build:ssr`, then `build:functions` (the functions `tsc` plus `build:copy-to-functions`). There is no `copy:hosting` script                                                                              |
| `npm run build:copy-to-functions` | `scripts/copy-ssr-to-functions.js`: copies the Angular build output into `functions/dist`                                                                                                                |
| `npm run prerender`               | `ng run sapp:prerender` (route `/`). Unused by any deploy, and it doesn't set `NODE_OPTIONS=--openssl-legacy-provider`: export it yourself                                                               |
| `npm run deploy`                  | `firebase deploy --only hosting,functions:web:ssr` with the local firebase-tools (see below)                                                                                                             |
| `npm run build:deploy`            | `build`, then `deploy`                                                                                                                                                                                   |
| `npm run serve:ssr`               | `node dist/sapp/server/main.js`                                                                                                                                                                          |
| `npm run test:scripts`            | `node --test` on the script tests listed in `package.json` (copy, SSR target check, staging config generator, deploy-config invariants, app links, trial copy, contact email, frame options). CI runs it |
| `npm run test:ssr`                | `scripts/ssr-smoke.js`: renders `/`, `/pricing`, `/signup` and `/login` from `functions/dist` (after `build:ssr`, functions `npm ci`, `build:copy-to-functions`). Not in CI                              |

`.firebaserc` defaults to `phoenix-cleanhouse`, so `npm run deploy` and `npm run build:deploy` deploy to **production**.
Staging deploys always name `--project regroup-e2e`. Its `rats-dev` hosting target is an unused legacy entry:
`firebase.json`'s `hosting` block sets no `target`, so no deploy reads it.

**Local firebase-tools.** The npm scripts use `node_modules/.bin/firebase`, and `package.json` pins
`firebase-tools ^8.0.0` (8.2.0 when last installed), which predates functions codebases and params. The staging deploys
used the global CLI (15.x). Whether 8.x can deploy this package at all is unverified: use the global `firebase` until it
is upgraded or checked.

## What the predeploy hooks check

`dist/` and `functions/dist/` hold whichever build ran last, so rebuild with `npm run build` before any production
deploy. The `predeploy` hooks in `firebase.json` refuse a bundle built for another project; they don't check that the
build is fresh. Every hosting or functions deploy runs `scripts/verify-ssr-target.js --expect "$GCLOUD_PROJECT"` on
everything that ships (`dist/sapp/browser`, `functions/dist/sapp/browser`, `functions/dist/sapp/server`), and requires
the function's SSR template to be the hosted `index.html` (`--identical`). What each root needs:

- `regroup-e2e`: the staging id and web API key, and no placeholder Stripe key.
- `phoenix-cleanhouse`: the production id and the `pk_live_` key from `environment.prod.ts` (so a dev-mode `ng build` is
  refused), and nothing containing `regroup-e2e`.
- any other project: its id, and nothing containing `regroup-e2e`.

The hosting predeploy also runs `scripts/verify-app-links.mjs` (below).

## Staging (`regroup-e2e`)

Deployed at <https://regroup-e2e.web.app>. Both halves (browser and SSR server) are built against staging. The bundle
also carries production's whole environment object, including its `pk_live_` publishable key, unused:
`e2e-staging-guard.ts` imports `environment.prod.ts` to refuse those values in the staging config.

Inputs, outside the repo in `~/.config/regroup-e2e/` (directory mode 700, files 600, never committed):

- `firebase-web-config.json`: the `regroup-e2e` web app's Firebase config
  (`firebase apps:sdkconfig WEB --project regroup-e2e`).
- `stripe-e2e-publishable-key.txt`: the e2e Stripe sandbox's `pk_test_` key, the bare value on one line. Without it the
  generator writes a placeholder: pages render, checkout doesn't work, and the staging deploy check refuses the build.

Committed param files: `functions/.env.regroup-e2e` (`SSR_MIN_INSTANCES=0`, so staging keeps no standing instance and
the deploy doesn't need `--force`) and `functions/.env.phoenix-cleanhouse` (`SSR_MIN_INSTANCES=1`). Every deploy project
needs its file: a non-interactive deploy refuses a param with no value, whatever its default. They hold non-secret
params only; secrets go in Secret Manager (`defineSecret`), never in these files.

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

The staging builds use the production build settings (optimized, hashed, no source maps) and production mode; only the
environment file differs. `scripts/deploy-config.test.js` holds that parity, the predeploy wiring, and a param value per
project.

## Universal-link files (`apple-app-site-association`, `assetlinks.json`)

One source, `../../app-links.json` (claimed paths `/invite`, `/app/*`, `/checkout-return`; per project: domain, iOS app
IDs, Android package + SHA-256). `scripts/generate-app-links.mjs --project <id> --out <dir> [--root <public dir>]`
writes the AASA and assetlinks files; `build:ssr` (project `phoenix-cleanhouse`) and `build:ssr:e2e-staging`
(`regroup-e2e`) run it after the browser build. It refuses an unknown project, and any fingerprint that isn't a real
SHA-256. Marketing and account pages (`/`, `/pricing`, `/signup`, `/my-account`, `/login`) are never claimed; Android
path filtering lives in the mobile manifest.

- Firebase Hosting answers `/.well-known/apple-app-site-association`, `/apple-app-site-association` and
  `/.well-known/assetlinks.json` itself (empty AASA, `[]`), ahead of rewrites, so the build writes real files at those
  exact paths (`--root`), and `firebase.json`'s ignore keeps `.well-known` (`**/.!(well-known)`). The
  `/app-links/*.json` copies and the rewrites to them are only a fallback: what is served is the real files at the exact
  paths; headers set `Content-Type: application/json`.
- **Production fingerprint is an owner input.** `phoenix-cleanhouse`'s Play app-signing SHA-256 is still
  `<OWNER: Play app-signing SHA-256>` in `app-links.json`, so a production web build leaves `com.regroup.app` out of
  `assetlinks.json` (an empty list) and prints a WARNING until the owner adds it: Android App Links don't verify in
  production until then, and invitees open the app from the landing page. Any other non-SHA-256 value is refused.
  Staging uses the standard Android debug keystore fingerprint (the e2eStaging build is debug-signed).
- Predeploy: `scripts/verify-app-links.mjs --project "$GCLOUD_PROJECT"` (in the hosting `predeploy`) regenerates the
  files for the deploy's project and refuses a build whose five files are missing or differ, so a build for the wrong
  project can't ship its app IDs.
- Check a deploy: `node scripts/check-app-links.mjs https://regroup-e2e.web.app --project regroup-e2e` (the origin must
  be https on the project's own domain; `--allow-host localhost` is the only override; all three URLs: 200,
  `application/json`, no redirect, body equal to the generated files). Tests: `npm run test:scripts`
  (`scripts/__tests__/app-links.test.mjs`).

## Local emulator build (`e2e-emulator`)

`ng serve --configuration e2e-emulator` (or `ng build`) swaps in `environment.e2e-emulator.ts`: the `demo-regroup-e2e`
project id (emulator-only, so nothing reaches production) and the emulator ports from
`../../mobile/firebase/firebase.json` (auth 9099, firestore 8080, storage 9199) plus functions 5001. It is fail-closed: the
`APP_INITIALIZER` in `src/app/emulator-providers.ts` aborts bootstrap unless the id is a `demo-` id and all four
emulators answer. CSR only: `server` and `serve-ssr` have no `e2e-emulator` configuration. No npm script wraps it, so
set `NODE_OPTIONS=--openssl-legacy-provider` yourself.

## Rendering and hosting

- **Browser**: `dist/sapp/browser/`. Hosting serves the JS, CSS and asset files directly. `index.html` is deliberately
  in `firebase.json`'s `ignore` list so it is NOT uploaded: Hosting matches static files before rewrites, so an uploaded
  `index.html` would make `/` serve the un-rendered CSR shell while every other route rendered server-side.
- **SSR**: `dist/sapp/server/main.js`, executed by the `ssr` Cloud Function. Hosting rewrites `**` to it, so every route
  with no matching static file is server-rendered. Two rewrites come first: `/connect/stripe-return` →
  `stripeConnectReturn` and `/connect/stripe-refresh` → `stripeConnectReauth`, both `default`-codebase functions in
  `../functions`. They are the Stripe Connect onboarding redirects, and `connectBaseUrl()`
  (`../../functions/src/util/connectUrls.ts`) builds them from `CONNECT_BASE_URL`, which must be this site's `/connect`
  prefix. Change or reorder these rewrites and onboarding breaks after the operator enters bank details; keep them above
  `**`, and keep `CONNECT_BASE_URL` in step.
- `server.ts` is the Express entry point for SSR; it uses `domino` to shim `window`/`document` globals in Node.
  `src/app/app.server.module.ts` bootstraps the server-side module.
- Clickjacking: `firebase.json`'s `**` header sends `X-Frame-Options: SAMEORIGIN` for static files; `ssr` sends it on
  every HTML response (`scripts/__tests__/frame-options.test.mjs`).

## Vendor scripts (`src/assets/js/`, #180)

`src/index.html` loads them as plain `<script>` tags. They were missing from every build until #180
(`regroup/.gitignore` ignored `**/*.min.js`; it now has an exception for this folder), and
`scripts/deploy-config.test.js` fails if one goes missing or ignored again. The folder is third-party code, exempt from
the pre-commit 300-line limit. Sources: `jquery-3.3.1.min.js`, `popper.min.js` (popper.js 1.14.7, `dist/umd`) and
`bootstrap.min.js` (4.3.1, `dist/js`) are the npm releases, unmodified. `plugins.min.js` (Waypoints, counterup, Slick,
Owl Carousel, fancyBox, AOS, WOW, countdown, Font Awesome 5.11.2 JS) and `scripts.js` (the sApp theme's init) are this
site's own 2022 copies, restored from the Wayback Machine snapshots of regroup-app.com (2022-06-25): `plugins.min.js`
byte for byte, `scripts.js` with one change, `.app-screenshots` → `.app-screenshots.not('.slick-initialized')`, because
`ScreenshotOneComponent` already starts that slider and Slick throws on a second init, aborting the rest of the theme's
ready handler. Code that calls `$` still goes through `jquery()` / `jqueryPlugin(name)` in `src/app/util/jquery.ts`, so
a script that fails to load can't blank the page.

## Error reporting in the browser (Sentry, S11)

`src/app/sentry/`: `sentry-browser.ts` (options and init, called from `main.ts` before bootstrap) and
`sentry-error-handler.ts` (Angular `ErrorHandler`, in `AppModule`'s providers: it still logs to the console, and reports
only in the browser). On only in a production build whose Firebase project is `phoenix-cleanhouse` and with
`SENTRY_WEB_DSN` set; it is empty until the owner creates the project
(`../../docs/operations/environment-and-secrets.md`, "Sentry"), so dev, e2e-emulator and e2e-staging builds never
report.

- **SDK:** `@sentry/browser` 7.120.4, pinned. `@sentry/angular` has never supported Angular 9 (its peers start at
  Angular 10) and 8.x needs TypeScript 4.9, so this is the plain browser SDK, the last major with TypeScript 3.8 types,
  plus our own handler. Revisit with the Angular upgrade.
- **Privacy:** `sendDefaultPii: false`, `defaultIntegrations: false` (so no click, console, XHR or navigation
  breadcrumbs and no request URL, user agent or referrer), no sessions, tracing or replay, and `scrub.ts` rebuilds every
  event from an allowlist. `scrub.ts` is a copy of `../../functions/src/util/sentry/scrub.ts`, tested from there
  (`sentryScrub.test.ts` covers all four copies, the mobile app's included); keep it TypeScript 3.8 and ES2018, with no
  regex lookbehind (older Safari can't parse it, which would stop the bundle).
- The CSP allows `https://*.sentry.io` in `connect-src`. Production builds have no source maps, so Sentry shows minified
  stacks.
